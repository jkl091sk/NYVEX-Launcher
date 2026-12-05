use crate::{Failure, Result};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
pub struct Target {
    path: String,
    directory: Option<String>,
    args: Vec<String>,
}

#[tauri::command]
pub async fn resolve_shortcut(path: String) -> Result<Target> {
    tauri::async_runtime::spawn_blocking(move || resolve(Path::new(&path)))
        .await
        .map_err(|_| Failure::File)?
}

#[cfg(windows)]
fn resolve(path: &Path) -> Result<Target> {
    use std::{os::windows::ffi::OsStrExt, ptr, slice};
    use windows::{
        core::{Interface, PCWSTR},
        Win32::{
            Foundation::{LocalFree, HLOCAL},
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ,
            },
            UI::Shell::{CommandLineToArgvW, IShellLinkW, ShellLink},
        },
    };

    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.eq_ignore_ascii_case("lnk"))
    {
        return Err(Failure::InvalidInput);
    }
    let path: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
    let read = |buffer: &[u16]| {
        let len = buffer
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..len])
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|_| Failure::File)?;
        let _apartment = Apartment;
        let link: IShellLinkW =
            CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(|_| Failure::File)?;
        let file: IPersistFile = link.cast().map_err(|_| Failure::File)?;
        file.Load(PCWSTR(path.as_ptr()), STGM_READ)
            .map_err(|_| Failure::File)?;
        let mut buffer = vec![0; 32768];
        link.GetPath(&mut buffer, ptr::null_mut(), 0)
            .map_err(|_| Failure::File)?;
        let path = read(&buffer);
        let executable = Path::new(&path);
        if !executable.is_absolute()
            || !executable.is_file()
            || !executable
                .extension()
                .and_then(|v| v.to_str())
                .is_some_and(|v| v.eq_ignore_ascii_case("exe"))
        {
            return Err(Failure::InvalidInput);
        }
        buffer.fill(0);
        link.GetWorkingDirectory(&mut buffer)
            .map_err(|_| Failure::File)?;
        let directory = read(&buffer);
        buffer.fill(0);
        link.GetArguments(&mut buffer).map_err(|_| Failure::File)?;
        let command: Vec<_> = format!("nyvex {}", read(&buffer))
            .encode_utf16()
            .chain([0])
            .collect();
        let mut count = 0;
        let argv = CommandLineToArgvW(PCWSTR(command.as_ptr()), &mut count);
        if argv.is_null() {
            return Err(Failure::File);
        }
        let args: Result<Vec<_>> = slice::from_raw_parts(argv, count as usize)
            .iter()
            .skip(1)
            .map(|arg| arg.to_string().map_err(|_| Failure::File))
            .collect();
        let _ = LocalFree(Some(HLOCAL(argv.cast())));
        Ok(Target {
            path,
            directory: (!directory.is_empty()).then_some(directory),
            args: args?,
        })
    }
}

#[cfg(not(windows))]
fn resolve(_: &Path) -> Result<Target> {
    Err(Failure::Unsupported)
}
