use serde::Serialize;
use sysinfo::{Disks, System};

pub struct Monitor {
    system: System,
}

#[derive(Serialize)]
pub struct Metrics {
    cpu: f32,
    cores: Vec<f32>,
    cpu_name: String,
    gpu_name: Option<String>,
    ram_used: u64,
    ram_total: u64,
    ram_available: u64,
    uptime: u64,
    os: String,
    disks: Vec<Disk>,
}

#[derive(Serialize)]
struct Disk {
    name: String,
    used: u64,
    total: u64,
}

impl Monitor {
    pub fn new() -> Self {
        let mut system = System::new();
        system.refresh_cpu_all();
        Self { system }
    }

    pub fn sample(&mut self) -> Metrics {
        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        Metrics {
            cpu: self.system.global_cpu_usage(),
            cores: self
                .system
                .cpus()
                .iter()
                .map(|cpu| cpu.cpu_usage())
                .collect(),
            cpu_name: self
                .system
                .cpus()
                .first()
                .map(|cpu| cpu.brand().to_owned())
                .unwrap_or_default(),
            gpu_name: gpu_name(),
            ram_used: self.system.used_memory(),
            ram_total: self.system.total_memory(),
            ram_available: self.system.available_memory(),
            uptime: System::uptime(),
            os: System::long_os_version().unwrap_or_default(),
            disks: Disks::new_with_refreshed_list()
                .list()
                .iter()
                .map(|disk| Disk {
                    name: disk.mount_point().to_string_lossy().into_owned(),
                    total: disk.total_space(),
                    used: disk.total_space().saturating_sub(disk.available_space()),
                })
                .collect(),
        }
    }
}

#[cfg(windows)]
fn gpu_name() -> Option<String> {
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE,
    };
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        for index in 0..32 {
            let desc = factory.EnumAdapters1(index).ok()?.GetDesc1().ok()?;
            if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0 {
                let end = desc
                    .Description
                    .iter()
                    .position(|&unit| unit == 0)
                    .unwrap_or(desc.Description.len());
                return Some(String::from_utf16_lossy(&desc.Description[..end]));
            }
        }
        None
    }
}

#[cfg(not(windows))]
fn gpu_name() -> Option<String> {
    None
}
