// 2nd Renaissance desktop shell: starts the bundled engine (Node + server.js) with no console window,
// waits for it, then shows the interface in a native window. Closing the window stops the engine.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

const PORT: u16 = 8790;

struct Engine(Mutex<Option<Child>>);

fn engine_up() -> bool {
    TcpStream::connect_timeout(&([127, 0, 0, 1], PORT).into(), Duration::from_millis(200)).is_ok()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let res = app.path().resource_dir()?;
            let app_dir = res.join("app");
            let node = if cfg!(windows) { res.join("node").join("node.exe") } else { res.join("node").join("node") };

            // If an engine is already answering (for example the browser version), reuse it.
            let child = if engine_up() {
                None
            } else {
                let mut cmd = Command::new(&node);
                cmd.arg(app_dir.join("server.js"))
                    .current_dir(&app_dir)
                    .env("RENAISSANCE_PORT", PORT.to_string());
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
                }
                Some(cmd.spawn()?)
            };
            app.manage(Engine(Mutex::new(child)));

            let start = Instant::now();
            while !engine_up() && start.elapsed() < Duration::from_secs(30) {
                std::thread::sleep(Duration::from_millis(150));
            }

            let url = tauri::Url::parse(&format!("http://127.0.0.1:{PORT}/"))?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("2nd Renaissance")
                .inner_size(1280.0, 860.0)
                .min_inner_size(720.0, 520.0)
                .center()
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("2nd Renaissance could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(engine) = app.try_state::<Engine>() {
                    if let Some(mut child) = engine.0.lock().unwrap().take() {
                        let _ = child.kill();
                    }
                }
            }
        });
}
