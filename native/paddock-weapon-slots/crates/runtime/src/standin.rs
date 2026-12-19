//! Proxy del `amd_fidelityfx_loader_xbox.dll` del juego (la misma idea que el
//! stand-in de TrueKeys): el DLL original se conserva como
//! `amd_fidelityfx_loader_xbox_original.dll`; este archivo ocupa su lugar,
//! arranca el mod en DllMain y reenvía las cinco exportaciones al original.

use core::ffi::c_void;

use crate::{paddock_weapons_start, PADDOCK_WEAPONS_IMPORT_DIR};

/// Build soportada del ejecutable (timestamp y tamaño de imagen; la misma que
/// usa TrueKeys 0.6.2).
const BUILD_TIME_STAMP: u32 = 0x6AF7_83D4;
const BUILD_IMAGE_SIZE: u32 = 0x0B06_D000;
const BUILD_IMPORT_DIR: [u32; 2] = [0x0679_1AB4, 0x564];

#[link(name = "amd_fidelityfx_loader_xbox_original", kind = "raw-dylib")]
extern "C" {
    #[link_name = "ffxConfigure"]
    fn original_configure();
    #[link_name = "ffxCreateContext"]
    fn original_create_context();
    #[link_name = "ffxDestroyContext"]
    fn original_destroy_context();
    #[link_name = "ffxDispatch"]
    fn original_dispatch();
    #[link_name = "ffxQuery"]
    fn original_query();
}

#[link(name = "api-ms-win-core-libraryloader-l1-2-0", kind = "raw-dylib")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> *mut c_void;
}

macro_rules! forward {
    ($export:ident, $original:ident) => {
        #[no_mangle]
        #[unsafe(naked)]
        pub unsafe extern "C" fn $export() {
            core::arch::naked_asm!("jmp {}", sym $original);
        }
    };
}

forward!(paddock_ffx_configure, original_configure);
forward!(paddock_ffx_create_context, original_create_context);
forward!(paddock_ffx_destroy_context, original_destroy_context);
forward!(paddock_ffx_dispatch, original_dispatch);
forward!(paddock_ffx_query, original_query);

/// La imagen en `base` es la build soportada (cabecera PE mapeada).
unsafe fn supported(base: usize) -> bool {
    if (base as *const u16).read_unaligned() != 0x5A4D {
        return false;
    }
    let nt = base + ((base + 0x3C) as *const u32).read_unaligned() as usize;
    let stamp = ((nt + 8) as *const u32).read_unaligned();
    let size = ((nt + 0x18 + 56) as *const u32).read_unaligned();
    stamp == BUILD_TIME_STAMP && size == BUILD_IMAGE_SIZE
}

/// La imagen ya lleva TrueKeys incrustado por el viejo parche (sección `.tkeys`).
unsafe fn patched(base: usize) -> bool {
    let nt = base + ((base + 0x3C) as *const u32).read_unaligned() as usize;
    let count = ((nt + 6) as *const u16).read_unaligned() as usize;
    let optional = ((nt + 0x14) as *const u16).read_unaligned() as usize;
    let first = nt + 0x18 + optional;
    (0..count.min(96)).any(|i| {
        core::slice::from_raw_parts((first + 40 * i) as *const u8, 8).starts_with(b".tkeys")
    })
}

#[no_mangle]
pub extern "system" fn paddock_weapons_dll_main(
    _module: *mut c_void,
    reason: u32,
    _reserved: *mut c_void,
) -> i32 {
    const DLL_PROCESS_ATTACH: u32 = 1;
    if reason == DLL_PROCESS_ATTACH {
        let base = unsafe { GetModuleHandleW(core::ptr::null()) } as usize;
        if base != 0 && unsafe { supported(base) && !patched(base) } {
            unsafe {
                core::ptr::write_volatile(&raw mut PADDOCK_WEAPONS_IMPORT_DIR, BUILD_IMPORT_DIR);
            }
            paddock_weapons_start(base);
        }
    }
    1
}
