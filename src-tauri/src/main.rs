// ElementChat desktop: menjalankan mesin (Node.js) di belakang layar, membuka dashboard,
// menetap di tray supaya overlay di OBS tetap hidup, dan memperbarui diri sendiri.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpStream},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
    thread,
    time::{Duration, Instant},
};
use serde_json::json;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::PageLoadEvent,
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_updater::{Update, UpdaterExt};

// Jangan diganti: link yang sudah terpasang di OBS memakai port ini.
const PORT: u16 = 3000;

#[derive(Default)]
struct Engine {
    child: Mutex<Option<Child>>,
    quitting: AtomicBool,
}

/// Keadaan update. Tampilannya digambar oleh dashboard (fungsi ecUpdate di index.html).
#[derive(Default)]
struct Updating {
    shown: Mutex<Option<String>>,
    found: Mutex<Option<Update>>,
    busy: AtomicBool,
}

/// Panel chat mengambang: chat live di atas game, hanya untuk mata streamer.
#[derive(Default)]
struct Panel {
    kunci: AtomicBool,
    pintas: AtomicBool,
    letak: Mutex<Option<(i32, i32, u32, u32)>>,
}

/// Teks menu di dekat jam; ikut bahasa yang dipilih di dashboard.
#[derive(Default)]
struct TrayText(Mutex<Vec<(MenuItem<tauri::Wry>, &'static str, &'static str)>>);

/// Bahasa aplikasi, disimpan mesin di data/bahasa.txt. Belum ada = Indonesia.
fn english(app: &AppHandle) -> bool {
    app.path().app_data_dir().ok().and_then(|d| std::fs::read_to_string(d.join("data").join("bahasa.txt")).ok()).is_some_and(|s| s.trim() == "en")
}

fn tr<'a>(app: &AppHandle, id: &'a str, en: &'a str) -> &'a str { if english(app) { en } else { id } }

fn refresh_tray(app: &AppHandle) {
    let en = english(app);
    for (item, a, b) in app.state::<TrayText>().0.lock().unwrap().iter() { let _ = item.set_text(if en { b } else { a }); }
}

fn show_update(app: &AppHandle, state: serde_json::Value) {
    let js = format!("window.ecUpdate&&ecUpdate({state})");
    *app.state::<Updating>().shown.lock().unwrap() = Some(js.clone());
    if let Some(w) = app.get_webview_window("dashboard") { let _ = w.eval(js); }
}

/// Siapa yang menjawab di port kita: Some(true) = ElementChat, Some(false) = aplikasi lain, None = kosong.
fn probe() -> Option<bool> { health().map(|b| b.contains("\"app\":\"ElementChat\"")) }

fn musik() -> bool { health().is_some_and(|b| b.contains("\"musik\":true")) }

fn health() -> Option<String> {
    let mut s = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, PORT)), Duration::from_millis(400)).ok()?;
    let _ = s.set_read_timeout(Some(Duration::from_millis(1500)));
    let _ = s.write_all(b"GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    let mut b = String::new();
    let _ = s.take(4096).read_to_string(&mut b);
    Some(b)
}

/// Node.js tidak menerima awalan \\?\ yang dipakai Windows untuk path panjang.
fn plain(p: PathBuf) -> PathBuf {
    match p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) { Some(s) if !s.starts_with("UNC") => s.into(), _ => p }
}

fn spawn_engine(app: &AppHandle) -> Result<Child, String> {
    let e = |x: &dyn std::fmt::Display| x.to_string();
    let exe = std::env::current_exe().map_err(|x| e(&x))?;
    let bin = exe.with_file_name(if cfg!(windows) { "elementchat-engine.exe" } else { "elementchat-engine" });
    let js = plain(app.path().resource_dir().map_err(|x| e(&x))?.join("mesin").join("server.cjs"));
    let data = plain(app.path().app_data_dir().map_err(|x| e(&x))?);
    std::fs::create_dir_all(&data).map_err(|x| e(&x))?;
    let log = std::fs::File::create(data.join("log.txt")).map_err(|x| e(&x))?;
    let mut c = Command::new(bin);
    // stdin dibiarkan terbuka: begitu aplikasi ini mati, mesinnya ikut berhenti sendiri
    c.arg(js).env("EC_APP", "1").env("PORT", PORT.to_string()).env("DATA_DIR", data.join("data")).current_dir(&data)
        .stdin(Stdio::piped()).stdout(log.try_clone().map_err(|x| e(&x))?).stderr(log);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // tanpa jendela terminal
    }
    c.spawn().map_err(|x| e(&x))
}

fn stop_engine(app: &AppHandle) {
    let st = app.state::<Engine>();
    st.quitting.store(true, Ordering::SeqCst);
    let child = st.child.lock().unwrap().take();
    if let Some(mut c) = child {
        // stdin ditutup = tanda untuk berhenti; mesin sempat melapor ke daftar streamer, lalu keluar sendiri
        drop(c.stdin.take());
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_millis(1800) && matches!(c.try_wait(), Ok(None)) { thread::sleep(Duration::from_millis(50)); }
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// Menjaga mesin tetap hidup. Kalau berhenti sendiri, dinyalakan lagi.
fn keep_alive(app: AppHandle) {
    thread::spawn(move || {
        let st = app.state::<Engine>();
        let mut fails = 0;
        loop {
            if st.quitting.load(Ordering::SeqCst) { return; }
            let started = Instant::now();
            match spawn_engine(&app) {
                Ok(c) => {
                    *st.child.lock().unwrap() = Some(c);
                    loop {
                        thread::sleep(Duration::from_millis(500));
                        match st.child.lock().unwrap().as_mut() { None => return, Some(c) => if !matches!(c.try_wait(), Ok(None)) { break } }
                    }
                }
                Err(e) => eprintln!("mesin gagal dijalankan: {e}"),
            }
            fails = if started.elapsed() > Duration::from_secs(60) { 1 } else { fails + 1 };
            if fails >= 5 { fatal(&app, tr(&app, "Mesin ElementChat berhenti terus. Coba buka ulang aplikasinya. Kalau masih begitu, kirim file log.txt dari folder data ElementChat.", "The ElementChat engine keeps stopping. Try reopening the app. If it still happens, send us log.txt from the ElementChat data folder.")); return; }
            thread::sleep(Duration::from_secs(1));
        }
    });
}

fn fatal(app: &AppHandle, msg: &str) {
    app.dialog().message(msg).title("ElementChat").kind(MessageDialogKind::Error).blocking_show();
    stop_engine(app);
    app.exit(1);
}

/// Membuka dashboard. Selalu di thread sendiri: membuat jendela dari event tray bisa macet di Windows.
fn nyala_js(app: &AppHandle) -> String { format!("window.ecNyala&&ecNyala({})", app.autolaunch().is_enabled().unwrap_or(false)) }
fn open_dashboard(app: &AppHandle) { jendela(app, true) }

/// `tampil` = false: jendela disiapkan tersembunyi, hanya supaya request lagu ada suaranya.
fn jendela(app: &AppHandle, tampil: bool) {
    let app = app.clone();
    thread::spawn(move || {
        if let Some(w) = app.get_webview_window("dashboard") {
            if !tampil { return; }
            let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus();
            return;
        }
        let url = format!("http://localhost:{PORT}/").parse().unwrap();
        if let Err(e) = WebviewWindowBuilder::new(&app, "dashboard", WebviewUrl::External(url))
            // tombol di jendela update "membuka" alamat ini; ditangkap di sini, tidak pernah benar-benar dibuka
            .on_navigation({ let app = app.clone(); move |u| match u.path() {
                "/__aplikasi/update" => { install_update(&app); false }
                "/__aplikasi/panel" => { balik_panel(&app); false }
                // nyala bersama Windows, diatur dari halaman Pasang di OBS
                p @ ("/__aplikasi/nyala/0" | "/__aplikasi/nyala/1") => {
                    let a = app.autolaunch();
                    let r = if p.ends_with('1') { a.enable() } else { a.disable() };
                    if let Err(e) = r { eprintln!("nyala otomatis: {e}"); }
                    if let Some(w) = app.get_webview_window("dashboard") { let _ = w.eval(nyala_js(&app)); }
                    false
                }
                "/__aplikasi/nanti" => { *app.state::<Updating>().shown.lock().unwrap() = None; false }
                _ => true,
            }})
            .on_page_load(|w, p| if p.event() == PageLoadEvent::Finished {
                refresh_tray(w.app_handle()); // dashboard memuat ulang setelah bahasanya diganti
                let js = w.state::<Updating>().shown.lock().unwrap().clone();
                if let Some(js) = js { let _ = w.eval(js); }
                let _ = w.eval(nyala_js(w.app_handle()));
                let _ = w.eval(panel_js(w.app_handle()));
            })
            .title("ElementChat").inner_size(1360.0, 860.0).min_inner_size(420.0, 520.0).center().visible(tampil).build()
        {
            eprintln!("jendela gagal dibuka: {e}");
        }
    });
}

const PINTAS: &str = "Ctrl+Shift+L";

fn panel_js(app: &AppHandle) -> String {
    let st = app.state::<Panel>();
    format!("window.ecPanel&&ecPanel({})", json!({ "buka": app.get_webview_window("panel").is_some(), "kunci": st.kunci.load(Ordering::SeqCst), "pintas": st.pintas.load(Ordering::SeqCst) }))
}

fn kabari_panel(app: &AppHandle) {
    let js = panel_js(app);
    for l in ["dashboard", "panel"] { if let Some(w) = app.get_webview_window(l) { let _ = w.eval(js.clone()); } }
}

fn berkas_panel(app: &AppHandle) -> Option<PathBuf> { app.path().app_data_dir().ok().map(|d| d.join("panel.json")) }

fn simpan_letak(app: &AppHandle) {
    let l = *app.state::<Panel>().letak.lock().unwrap();
    if let (Some(l), Some(f)) = (l, berkas_panel(app)) { let _ = std::fs::write(f, json!(l).to_string()); }
}

fn catat_letak(app: &AppHandle) {
    let Some(w) = app.get_webview_window("panel") else { return };
    if let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) {
        if p.x > -30000 && s.width > 0 { *app.state::<Panel>().letak.lock().unwrap() = Some((p.x, p.y, s.width, s.height)); }
    }
}

/// Posisi terakhir dipakai lagi hanya kalau bagian atas panelnya masih di dalam salah satu monitor.
fn pasang_letak(app: &AppHandle, w: &WebviewWindow) {
    let Some((x, y, l, t)) = berkas_panel(app).and_then(|f| std::fs::read_to_string(f).ok()).and_then(|s| serde_json::from_str::<(i32, i32, u32, u32)>(&s).ok()) else { return };
    let ada = w.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        x + 60 > p.x && x + 60 < p.x + s.width as i32 && y + 10 > p.y && y + 40 < p.y + s.height as i32
    });
    if ada { let _ = w.set_size(PhysicalSize::new(l, t)); let _ = w.set_position(PhysicalPosition::new(x, y)); }
}

fn kunci_panel(app: &AppHandle, kunci: bool) {
    let Some(w) = app.get_webview_window("panel") else { return };
    if let Err(e) = w.set_ignore_cursor_events(kunci) { eprintln!("kunci panel: {e}"); return; }
    app.state::<Panel>().kunci.store(kunci, Ordering::SeqCst);
    catat_letak(app); simpan_letak(app); kabari_panel(app);
}

fn balik_kunci(app: &AppHandle) {
    if app.get_webview_window("panel").is_none() { return buka_panel(app) }
    kunci_panel(app, !app.state::<Panel>().kunci.load(Ordering::SeqCst))
}

fn tutup_panel(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let Some(w) = app.get_webview_window("panel") else { return };
        catat_letak(&app); simpan_letak(&app);
        let _ = app.global_shortcut().unregister(PINTAS);
        let _ = w.destroy();
        for _ in 0..40 { if app.get_webview_window("panel").is_none() { break } thread::sleep(Duration::from_millis(50)); }
        kabari_panel(&app);
    });
}

fn buka_panel(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        if app.get_webview_window("panel").is_some() { return; }
        app.state::<Panel>().kunci.store(false, Ordering::SeqCst);
        let url = format!("http://localhost:{PORT}/panel.html").parse().unwrap();
        let w = WebviewWindowBuilder::new(&app, "panel", WebviewUrl::External(url))
            .on_navigation({ let app = app.clone(); move |u| {
                let Some(x) = u.path().strip_prefix("/__aplikasi/panel/") else { return true };
                let w = app.get_webview_window("panel");
                match (x, w) {
                    ("geser", Some(w)) => { let _ = w.start_dragging(); }
                    ("ukur", Some(w)) => { let _ = w.as_ref().window().start_resize_dragging(tauri_runtime::ResizeDirection::SouthEast); }
                    ("kunci", _) => kunci_panel(&app, true),
                    ("tutup", _) => tutup_panel(&app),
                    ("pasang", _) => { tutup_panel(&app); open_dashboard(&app) } // kembali menempel di dashboard
                    _ => {}
                }
                false
            }})
            .on_page_load(|w, p| if p.event() == PageLoadEvent::Finished { let _ = w.eval(panel_js(w.app_handle())); })
            .title("ElementChat Panel").inner_size(340.0, 420.0).min_inner_size(200.0, 140.0).position(40.0, 120.0)
            .transparent(true).decorations(false).shadow(false).always_on_top(true).skip_taskbar(true).maximizable(false).minimizable(false)
            .content_protected(true) // tidak ikut terekam OBS walau memakai Display Capture
            .visible(false).build();
        match w {
            Ok(w) => {
                pasang_letak(&app, &w);
                let _ = w.show();
                // tombol pintas hanya dipegang selama panelnya terbuka
                let ok = app.global_shortcut().on_shortcut(PINTAS, |app, _, e| if e.state == ShortcutState::Pressed { balik_kunci(app) });
                if let Err(e) = &ok { eprintln!("tombol pintas: {e}"); }
                app.state::<Panel>().pintas.store(ok.is_ok(), Ordering::SeqCst);
                kabari_panel(&app);
            }
            Err(e) => eprintln!("panel gagal dibuka: {e}"),
        }
    });
}

fn balik_panel(app: &AppHandle) { if app.get_webview_window("panel").is_some() { tutup_panel(app) } else { buka_panel(app) } }

fn check_update(app: &AppHandle, manual: bool) {
    if app.state::<Updating>().busy.load(Ordering::SeqCst) { if manual { open_dashboard(app) } return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let h = app.clone();
        let found = match app.updater_builder().on_before_exit(move || stop_engine(&h)).build() {
            Ok(u) => u.check().await.map_err(|e| e.to_string()),
            Err(e) => Err(e.to_string()),
        };
        match found {
            Ok(Some(up)) => {
                let state = json!({ "tahap": "ada", "versi": up.version, "sekarang": up.current_version });
                *app.state::<Updating>().found.lock().unwrap() = Some(up);
                show_update(&app, state);
            }
            Ok(None) => if manual { show_update(&app, json!({ "tahap": "terbaru", "sekarang": app.package_info().version.to_string() })) },
            Err(e) => { eprintln!("cek update gagal: {e}"); if manual { show_update(&app, json!({ "tahap": "gagal", "cek": true })) } }
        }
        if manual { open_dashboard(&app) }
    });
}

fn install_update(app: &AppHandle) {
    let st = app.state::<Updating>();
    let Some(up) = st.found.lock().unwrap().clone() else { return };
    if st.busy.swap(true, Ordering::SeqCst) { return }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        show_update(&app, json!({ "tahap": "unduh", "persen": 0 }));
        let (a, b, mut got, mut last) = (app.clone(), app.clone(), 0u64, 0u64);
        let done = up.download_and_install(
            move |n, total| {
                got += n as u64;
                let pct = total.filter(|t| *t > 0).map_or(0, |t| (got * 100 / t).min(100));
                if pct != last { last = pct; show_update(&a, json!({ "tahap": "unduh", "persen": pct })) }
            },
            move || show_update(&b, json!({ "tahap": "pasang" })),
        ).await;
        if let Err(e) = done {
            eprintln!("update gagal: {e}");
            show_update(&app, json!({ "tahap": "gagal" }));
        }
        app.state::<Updating>().busy.store(false, Ordering::SeqCst);
    });
}

/// Pertama kali jendela ditutup, beri tahu bahwa aplikasinya masih jalan.
fn tray_hint(app: &AppHandle) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let mark = dir.join("sudah-diberi-tahu");
    if mark.exists() { return }
    let _ = std::fs::write(mark, "");
    app.dialog().message(tr(app, "ElementChat masih jalan di dekat jam supaya overlay di OBS tidak mati.\n\nUntuk menutupnya, klik kanan ikon ElementChat lalu pilih Keluar.", "ElementChat keeps running next to the clock so your OBS overlays stay on.\n\nTo close it, right-click the ElementChat icon and choose Quit.")).title("ElementChat").show(|_| {});
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| open_dashboard(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--diam"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Engine::default())
        .manage(Updating::default())
        .manage(Panel::default())
        .manage(TrayText::default())
        .setup(|app| {
            let h = app.handle().clone();
            let buka = MenuItem::with_id(app, "buka", "Buka dashboard", true, None::<&str>)?;
            let panel = MenuItem::with_id(app, "panel", "Buka atau tutup panel chat", true, None::<&str>)?;
            let kunci = MenuItem::with_id(app, "kunci", "Kunci atau atur panel chat", true, None::<&str>)?;
            let cek = MenuItem::with_id(app, "update", "Cek update", true, None::<&str>)?;
            let keluar = MenuItem::with_id(app, "keluar", "Keluar", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&buka, &panel, &kunci, &PredefinedMenuItem::separator(app)?, &cek, &PredefinedMenuItem::separator(app)?, &keluar])?;
            *app.state::<TrayText>().0.lock().unwrap() = vec![(buka, "Buka dashboard", "Open dashboard"), (panel, "Buka atau tutup panel chat", "Open or close chat panel"), (kunci, "Kunci atau atur panel chat", "Lock or adjust chat panel"), (cek, "Cek update", "Check for updates"), (keluar, "Keluar", "Quit")];
            refresh_tray(app.handle());
            TrayIconBuilder::with_id("tray").icon(app.default_window_icon().unwrap().clone()).tooltip("ElementChat").menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "buka" => open_dashboard(app),
                    "panel" => balik_panel(app),
                    "kunci" => balik_kunci(app),
                    "update" => check_update(app, true),
                    "keluar" => { stop_engine(app); app.exit(0) }
                    _ => {}
                })
                .on_tray_icon_event(|t, e| if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { open_dashboard(t.app_handle()) })
                .build(app)?;
            thread::spawn(move || {
                match probe() {
                    Some(true) => return fatal(&h, tr(&h, "ElementChat versi terminal (npm start) masih jalan. Tutup dulu dengan Ctrl + C di terminalnya, lalu buka lagi aplikasi ini.", "The terminal version of ElementChat (npm start) is still running. Close it with Ctrl + C in its terminal, then open this app again.")),
                    Some(false) => return fatal(&h, &if english(&h) { format!("Port {PORT} is used by another app. Close that app, then open ElementChat again.") } else { format!("Port {PORT} sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu buka lagi ElementChat.") }),
                    None => {}
                }
                keep_alive(h.clone());
                let t0 = Instant::now();
                while probe() != Some(true) {
                    if h.state::<Engine>().quitting.load(Ordering::SeqCst) { return; }
                    if t0.elapsed() > Duration::from_secs(40) { return fatal(&h, tr(&h, "ElementChat gagal dijalankan. Coba buka ulang aplikasinya.", "ElementChat could not start. Try reopening the app.")); }
                    thread::sleep(Duration::from_millis(150));
                }
                if !std::env::args().any(|a| a == "--diam") { open_dashboard(&h); } // dinyalakan Windows: cukup di tray
                check_update(&h, false);
                loop {
                    thread::sleep(Duration::from_secs(4));
                    if h.state::<Engine>().quitting.load(Ordering::SeqCst) { return; }
                    if h.get_webview_window("dashboard").is_none() && musik() { jendela(&h, false) }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("ElementChat gagal dibuka");

    app.run(|app, e| match e {
        // jendela ditutup = tetap di tray; benar-benar keluar hanya lewat menu Keluar
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        RunEvent::WindowEvent { label, event: WindowEvent::Moved(_) | WindowEvent::Resized(_), .. } if label == "panel" => catat_letak(app),
        // Alt+F4 di panel
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } if label == "panel" => { api.prevent_close(); tutup_panel(app) }
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } => {
            // request lagu dibunyikan oleh dashboard: selama dipakai, jendelanya disembunyikan saja supaya lagunya tidak berhenti
            if musik() {
                api.prevent_close();
                if let Some(w) = app.get_webview_window(&label) { let _ = w.hide(); }
            }
            tray_hint(app)
        }
        RunEvent::Exit => { simpan_letak(app); stop_engine(app) }
        _ => {}
    });
}
