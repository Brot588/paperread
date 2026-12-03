use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{Manager, WindowEvent};
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

struct AppDirs {
    data: PathBuf,
}

#[derive(Serialize, Deserialize, Default, Clone)]
struct Geometry {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    maximized: bool,
}

/// 选一个真的能写的目录。
/// 正常情况下用 %LOCALAPPDATA%\<identifier>；若被安全策略/沙箱拒绝，
/// 依次退回到 exe 同目录下的 paperread-data、系统临时目录。
fn pick_writable_dir(app: &tauri::AppHandle) -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = app.path().app_local_data_dir() {
        candidates.push(dir);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("paperread-data"));
        }
    }
    // 装到 Program Files 且 AppData 被策略锁住时的兜底
    if let Ok(profile) = app.path().home_dir() {
        candidates.push(profile.join("PaperRead-data"));
    }
    candidates.push(std::env::temp_dir().join("paperread-data"));

    for dir in candidates {
        if fs::create_dir_all(&dir).is_ok() {
            return dir;
        }
    }
    std::env::temp_dir()
}

fn data_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dirs = app.state::<AppDirs>();
    Ok(dirs.data.join("paperread-state.json"))
}

fn geometry_file(app: &tauri::AppHandle) -> PathBuf {
    app.state::<AppDirs>().data.join("window.json")
}

/// 返回工作区（物理像素）与缩放因子
fn monitor_info(window: &tauri::WebviewWindow) -> Option<(f64, f64, f64, f64, f64)> {
    let monitor = window.primary_monitor().ok().flatten()?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    Some((
        area.position.x as f64,
        area.position.y as f64,
        area.size.width as f64,
        area.size.height as f64,
        if scale > 0.1 { scale } else { 1.0 },
    ))
}

/// 没有历史记录时，按屏幕工作区给一个不会超出屏幕的默认尺寸
fn default_geometry(window: &tauri::WebviewWindow) -> Geometry {
    let (ax, ay, aw, ah, scale) = monitor_info(window).unwrap_or((0.0, 0.0, 1280.0, 800.0, 1.0));
    let aw_logical = aw / scale;
    let ah_logical = ah / scale;
    let w_logical = (aw_logical * 0.8).clamp(900.0, 1160.0);
    let h_logical = (ah_logical * 0.84).clamp(600.0, 820.0);
    let w = w_logical * scale;
    let h = h_logical * scale;
    Geometry {
        x: ax + (aw - w) / 2.0,
        y: ay + (ah - h) / 2.0,
        w,
        h,
        maximized: false,
    }
}

/// 历史记录可能来自分辨率更高的显示器，夹回当前工作区
fn clamp_to_work_area(window: &tauri::WebviewWindow, geo: &mut Geometry) {
    let Some((ax, ay, aw, ah, scale)) = monitor_info(window) else {
        return;
    };
    let min_w = 860.0 * scale;
    let min_h = 560.0 * scale;
    let margin = 16.0 * scale;
    geo.w = geo.w.clamp(min_w.min(aw - margin), (aw - margin).max(min_w));
    geo.h = geo.h.clamp(min_h.min(ah - margin), (ah - margin).max(min_h));
    geo.x = geo.x.max(ax + margin).min(ax + aw - geo.w - margin);
    geo.y = geo.y.max(ay + margin).min(ay + ah - geo.h - margin);
}

fn load_geometry(app: &tauri::AppHandle) -> Option<Geometry> {
    let path = geometry_file(app);
    let raw = fs::read_to_string(path).ok()?;
    let mut geo: Geometry = serde_json::from_str(&raw).ok()?;
    // 这里只做最基本的合理性检查，真正的边界由 clamp_to_work_area 按缩放处理
    if geo.w < 400.0 || geo.h < 300.0 {
        return None;
    }
    // 显示器拔掉后旧坐标可能落在屏幕外，直接放弃并居中
    if geo.x < -10000.0 || geo.y < -10000.0 || geo.x > 20000.0 || geo.y > 20000.0 {
        return None;
    }
    Some(geo)
}

fn save_geometry(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let path = geometry_file(app);
    let mut geo: Geometry = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();

    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        geo.maximized = true;
    } else {
        // 直接存物理像素，避免 DPI 换算带来的偏差
        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
            geo.x = pos.x as f64;
            geo.y = pos.y as f64;
            geo.w = size.width as f64;
            geo.h = size.height as f64;
            geo.maximized = false;
        }
    }

    if geo.w >= 400.0 && geo.h >= 300.0 {
        if let Ok(json) = serde_json::to_string(&geo) {
            let _ = fs::write(path, json);
        }
    }
}

/// 直接把 PDF 字节以 ArrayBuffer 形式交给前端（避免 JSON 数字数组的巨大开销）
#[tauri::command]
fn read_pdf(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(&path).map_err(|e| format!("无法读取文件: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn load_state(app: tauri::AppHandle) -> Result<String, String> {
    let path = data_file(&app)?;
    Ok(fs::read_to_string(path).unwrap_or_default())
}

#[tauri::command]
fn save_state(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let path = data_file(&app)?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(path, data).map_err(|e| e.to_string())
}

#[tauri::command]
fn file_exists(path: String) -> bool {
    std::path::Path::new(&path).is_file()
}

/// 命令行带的 PDF 路径（双击关联文件时由系统传入）
fn initial_pdf_from_args() -> Option<String> {
    std::env::args()
        .skip(1)
        .find(|arg| arg.to_lowercase().ends_with(".pdf") && std::path::Path::new(arg).is_file())
}

#[tauri::command]
fn initial_file() -> Option<String> {
    initial_pdf_from_args()
}

/// 把 .pdf 关联到本程序（写 HKCU，不需要管理员权限）
#[tauri::command]
fn associate_pdf() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("无法获取程序路径: {e}"))?;
    let exe_str = exe.to_string_lossy().to_string();

    match register_association(&exe_str) {
        Ok(()) => Ok("已设为默认 PDF 打开方式".to_string()),
        Err(_) => {
            // 受限环境（例如安全软件或沙箱）会拒绝本进程写注册表，
            // 退而生成一个 .reg 文件，用户双击导入即可。
            let path = write_reg_file(&exe, &exe_str)?;
            let _ = std::process::Command::new("explorer")
                .arg(format!("/select,{}", path.display()))
                .spawn();
            Ok(format!(
                "当前环境不允许直接写注册表，已生成 {}，双击导入即可生效",
                path.display()
            ))
        }
    }
}

fn register_association(exe_str: &str) -> std::io::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (prog, _) = hkcu.create_subkey(r"Software\Classes\PaperRead.PDF")?;
    prog.set_value("", &"PDF 文档")?;
    let (icon, _) = prog.create_subkey("DefaultIcon")?;
    icon.set_value("", &format!("\"{exe_str}\",0"))?;
    let (command, _) = prog.create_subkey(r"shell\open\command")?;
    command.set_value("", &format!("\"{exe_str}\" \"%1\""))?;

    let (ext, _) = hkcu.create_subkey(r"Software\Classes\.pdf")?;
    ext.set_value("", &"PaperRead.PDF")?;
    let (open_with, _) = ext.create_subkey("OpenWithProgids")?;
    open_with.set_value("PaperRead.PDF", &"")?;
    Ok(())
}

fn write_reg_file(exe: &std::path::Path, exe_str: &str) -> Result<PathBuf, String> {
    let dir = exe
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(std::env::temp_dir);
    let path = dir.join("关联PDF.reg");
    let escaped = exe_str.replace('\\', "\\\\");
    let body = format!(
        "Windows Registry Editor Version 5.00\r\n\r\n\
[HKEY_CURRENT_USER\\Software\\Classes\\PaperRead.PDF]\r\n@=\"PDF 文档\"\r\n\r\n\
[HKEY_CURRENT_USER\\Software\\Classes\\PaperRead.PDF\\DefaultIcon]\r\n@=\"\\\"{escaped}\\\",0\"\r\n\r\n\
[HKEY_CURRENT_USER\\Software\\Classes\\PaperRead.PDF\\shell\\open\\command]\r\n@=\"\\\"{escaped}\\\" \\\"%1\\\"\"\r\n\r\n\
[HKEY_CURRENT_USER\\Software\\Classes\\.pdf]\r\n@=\"PaperRead.PDF\"\r\n\r\n\
[HKEY_CURRENT_USER\\Software\\Classes\\.pdf\\OpenWithProgids]\r\n\"PaperRead.PDF\"=\"\"\r\n"
    );
    let mut bytes: Vec<u8> = vec![0xff, 0xfe];
    for unit in body.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    fs::write(&path, bytes).map_err(|e| format!("生成 .reg 失败: {e}"))?;
    Ok(path)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = pick_writable_dir(app.handle());
            app.manage(AppDirs {
                data: data_dir.clone(),
            });

            let window_config = app.config().app.windows[0].clone();
            let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?
                .data_directory(data_dir);

            let window = builder.build()?;

            // 先摆好位置再显示，避免启动时先在屏幕中央闪一下
            let geo = {
                let mut g = load_geometry(app.handle()).unwrap_or_else(|| default_geometry(&window));
                clamp_to_work_area(&window, &mut g);
                g
            };
            window
                .set_position(tauri::PhysicalPosition::new(geo.x as i32, geo.y as i32))
                .ok();
            window
                .set_size(tauri::PhysicalSize::new(geo.w as u32, geo.h as u32))
                .ok();
            window.show().ok();
            if geo.maximized {
                window.maximize().ok();
            }

            let handle = app.handle().clone();
            let win = window.clone();
            window.on_window_event(move |event| {
                if matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed) {
                    save_geometry(&handle, &win);
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_pdf,
            load_state,
            save_state,
            file_exists,
            initial_file,
            associate_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
