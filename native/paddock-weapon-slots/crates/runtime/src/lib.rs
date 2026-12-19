//! Paddock Weapon Slots: solo teclas 1-6 de armas para GTA VI PC (VODKA/LARP).
//!
//! Deriva de `truekeys` de fivenine / Night6767 (GPL-3.0-only, ver LICENSE y
//! README.md): reutiliza `weapons.rs` (inventario y función de equipar del
//! juego) y la infraestructura `truekeys-host`, pero NO instala el modo de
//! teclado/ratón, cámara, menús, mandos ni iconos de TrueKeys, y no toca
//! `bindings.ini`. Así VODKA/LARP conserva su propio modo de entrada y el
//! F10 sigue guardando y aplicando todos sus controles.
//!
//! - Gancho de inicio: primera consulta de fichero de UI del juego (como
//!   TrueKeys) para arrancar cuando las tablas del juego ya existen.
//! - Ganchos de equipar: siguen las selecciones propias del juego (rueda,
//!   recogidas) para que las teclas ciclen bien.
//! - Gancho de tick: la actualización de entrada del juego, una vez por
//!   frame; solo lee las teclas 1-6 y equipa el arma correspondiente.

#![no_std]

extern crate alloc;
extern crate truekeys_host as host;

mod peek;
mod standin;
mod weapons;

use alloc::string::String;
use core::fmt::Write as _;
use core::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use host::hooks::{redirect_with_tail_jumps, CallSite};
use host::lock::Lock;

#[global_allocator]
static HEAP: host::heap::Heap = host::heap::Heap;

/// Directorio de imports del ejecutable del juego (lo rellena `standin.rs`).
#[no_mangle]
pub static mut PADDOCK_WEAPONS_IMPORT_DIR: [u32; 2] = [0, 0];

// --- Registro mínimo en `paddock-weapon-slots.log` (se reinicia en cada inicio) ---------------

const LOG_FILE: &str = "paddock-weapon-slots.log";
const INVALID_HANDLE: usize = usize::MAX;
const GENERIC_WRITE: u32 = 0x4000_0000;
const FILE_SHARE_READ_WRITE: u32 = 0x0000_0003;
const CREATE_ALWAYS: u32 = 2;
const FILE_ATTRIBUTE_NORMAL: u32 = 0x80;

static LOG_HANDLE: AtomicUsize = AtomicUsize::new(0);
static LOG_LOCK: Lock<()> = Lock::new(());

fn log_line(args: core::fmt::Arguments<'_>) {
    use host::win;
    let create = win::CREATE_FILE_W.get();
    let write = win::WRITE_FILE.get();
    if create == 0 || write == 0 {
        return;
    }
    let mut text = String::new();
    let now = host::sys::now_ms();
    let _ = write!(&mut text, "[{now} ms] ");
    let _ = text.write_fmt(args);
    text.push_str("\r\n");
    let _guard = LOG_LOCK.lock();
    let mut handle = LOG_HANDLE.load(Ordering::Acquire);
    if handle == 0 {
        let path = host::fs::path(LOG_FILE);
        handle = unsafe {
            let f: extern "system" fn(*const u16, u32, u32, usize, u32, u32, usize) -> usize =
                core::mem::transmute(create);
            f(
                path.as_ptr(),
                GENERIC_WRITE,
                FILE_SHARE_READ_WRITE,
                0,
                CREATE_ALWAYS,
                FILE_ATTRIBUTE_NORMAL,
                0,
            )
        };
        if handle == 0 {
            handle = INVALID_HANDLE;
        }
        LOG_HANDLE.store(handle, Ordering::Release);
    }
    if handle == INVALID_HANDLE {
        return;
    }
    unsafe {
        let f: extern "system" fn(usize, *const u8, u32, *mut u32, usize) -> i32 = core::mem::transmute(write);
        let mut written = 0u32;
        f(handle, text.as_ptr(), text.len() as u32, &mut written, 0);
    }
}

// --- Inicio y gancho de la primera consulta de UI --------------------------------------------

const UI_FIND: u32 = 0x01A3_0100;
const UI_FIND_CALL: u32 = 0x01A3_00B0;

static STARTED: AtomicBool = AtomicBool::new(false);

/// Llamado por el proxy (DllMain) con la imagen del juego ya mapeada e imports enlazados.
pub(crate) fn paddock_weapons_start(image_base: usize) {
    if !host::hooks::set_game_base(image_base) {
        return;
    }
    unsafe {
        let dir = core::ptr::read_volatile(&raw const PADDOCK_WEAPONS_IMPORT_DIR);
        host::win::init(image_base, (dir[0], dir[1]));
    }
    host::log::open();
    let windows_ok = host::win::report();
    host::fs::init();
    log_line(format_args!("paddock-weapon-slots started, image={image_base:#x}"));
    if !windows_ok {
        log_line(format_args!("faltan funciones de Windows; el mod queda desactivado"));
        return;
    }
    let base = host::hooks::game_base();
    let size = host::hooks::game_size();
    if !weapons::functions_match(base, size) {
        log_line(format_args!("la funcion de equipar no coincide con esta build; mod desactivado"));
        return;
    }
    let sites = [CallSite {
        call_rva: UI_FIND_CALL,
        original_rva: UI_FIND,
        replacement: ui_find as *const core::ffi::c_void,
    }];
    match unsafe { redirect_with_tail_jumps(base, size, &sites, &[]) } {
        Ok(_) => log_line(format_args!("gancho de arranque instalado (consulta UI)")),
        Err(e) => log_line(format_args!("no se pudo instalar el gancho de arranque: {e}")),
    }
}

unsafe extern "system" fn ui_find(registry: usize, name: *const u8) -> *const u8 {
    let base = host::hooks::game_base();
    if base == 0 {
        return core::ptr::null();
    }
    let original: unsafe extern "system" fn(usize, *const u8) -> *const u8 =
        core::mem::transmute(base + UI_FIND as usize);
    let result = original(registry, name);
    if !result.is_null() && !name.is_null() {
        start_controls();
    }
    result
}

// --- Ganchos de equipar y tick por frame -----------------------------------------------------

const INPUT_UPDATE: u32 = 0x041C_B8E0;
const INPUT_UPDATE_CALL: u32 = 0x0223_303A;

fn start_controls() {
    if STARTED.swap(true, Ordering::AcqRel) {
        return;
    }
    let base = host::hooks::game_base();
    let size = host::hooks::game_size();
    if base == 0 || size == 0 {
        log_line(format_args!("no se pudo iniciar: imagen del juego desconocida"));
        return;
    }
    match unsafe { redirect_with_tail_jumps(base, size, &weapons::sites(), &[]) } {
        Ok(_) => {
            weapons::set_base(base);
            log_line(format_args!("ganchos de equipar instalados"));
        }
        Err(e) => {
            log_line(format_args!("no se pudieron instalar los ganchos de equipar: {e}"));
            return;
        }
    }
    let tick = [CallSite {
        call_rva: INPUT_UPDATE_CALL,
        original_rva: INPUT_UPDATE,
        replacement: input_update as *const core::ffi::c_void,
    }];
    match unsafe { redirect_with_tail_jumps(base, size, &tick, &[]) } {
        Ok(_) => log_line(format_args!("tick por frame instalado (input update)")),
        Err(e) => log_line(format_args!("no se pudo instalar el tick por frame: {e}")),
    }
}

unsafe extern "system" fn input_update() {
    let base = host::hooks::game_base();
    if base == 0 {
        return;
    }
    let update: unsafe extern "system" fn() = core::mem::transmute(base + INPUT_UPDATE as usize);
    update();
    tick(base);
}

// --- Estado de las teclas 1-6 y del inventario -----------------------------------------------

const LOCAL_PLAYER: usize = 0x0AB5_6E38;
const GAMEPLAY_PAD_OF_PED: usize = 0x0507_18B0;
const PAD_ONE: usize = 0x0AB7_78D0;
const VEHICLE_OF_PED: usize = 0x04DD_7510;

/// Mapeo de las teclas físicas 1..6 a los slots de `weapons::Slots::pick`:
/// 1 -> sidearm, 2 -> long gun, 3 -> long gun (cicla), 4 -> sidearm (cicla),
/// 5 -> melee, 6 -> unarmed. Es el mismo que tenías en TrueKeys.
const SLOT_BY_KEY: [u8; 6] = [3, 5, 5, 3, 2, 1];
const KEY_VKS: [u8; 6] = [0x31, 0x32, 0x33, 0x34, 0x35, 0x36];

struct TickState {
    slots: weapons::Slots,
    prev: [bool; 6],
    was_foot: bool,
}

impl TickState {
    const fn new() -> Self {
        TickState { slots: weapons::Slots::new(), prev: [false; 6], was_foot: false }
    }
}

static STATE: Lock<TickState> = Lock::new(TickState::new());
static TICK_COUNT: core::sync::atomic::AtomicU64 = core::sync::atomic::AtomicU64::new(0);

/// El jugador está a pie y con su propio pad (no en menú ni en vehículo).
unsafe fn on_foot(base: usize) -> bool {
    let player = ((base + LOCAL_PLAYER) as *const *const u8).read();
    if player.is_null() {
        return false;
    }
    let gameplay_pad: unsafe extern "system" fn(*const u8, u8) -> *const u8 =
        core::mem::transmute(base + GAMEPLAY_PAD_OF_PED);
    if gameplay_pad(player, 1) as usize != base + PAD_ONE {
        return false;
    }
    let vehicle_of: unsafe extern "system" fn(u32) -> *const u8 =
        core::mem::transmute(base + VEHICLE_OF_PED);
    vehicle_of(player.add(0x9C).cast::<u32>().read_unaligned()).is_null()
}

fn tick(base: usize) {
    if !weapons::installed() {
        return;
    }
    let focus = host::os::focused_window().is_some();
    let keyboard = host::keys::read_game_keyboard();
    let mut pressed = [false; 6];
    let mut new_state = [false; 6];
    for i in 0..6 {
        let down = focus
            && (keyboard.down(KEY_VKS[i]) || host::os::async_key_down(i32::from(KEY_VKS[i])));
        new_state[i] = down;
    }
    let Some(mut st) = STATE.try_lock() else { return };
    for i in 0..6 {
        pressed[i] = new_state[i] && !st.prev[i];
        st.prev[i] = new_state[i];
    }
    let foot = focus && unsafe { on_foot(base) };
    let tick_no = TICK_COUNT.fetch_add(1, Ordering::Relaxed) + 1;
    if tick_no == 1 || tick_no % 1200 == 0 {
        log_line(format_args!("tick #{tick_no}: foco={focus} a_pie={foot}"));
    }
    if !foot {
        st.was_foot = false;
        for i in 0..6 {
            if pressed[i] {
                log_line(format_args!("tecla {} pulsada fuera de pie (foco={focus})", i + 1));
            }
        }
        return;
    }
    let now = host::sys::now_ms();
    let need_sync = !st.was_foot
        || st.slots.synced_ms == 0
        || now.saturating_sub(st.slots.synced_ms) >= 2000;
    st.was_foot = true;
    if need_sync {
        if let Some(line) = st.slots.sync(base, now) {
            log_line(format_args!("{line}"));
        }
    }
    st.slots.follow();
    if !pressed.iter().any(|&p| p) {
        return;
    }
    for i in 0..6 {
        if !pressed[i] {
            continue;
        }
        let key = i + 1;
        let slot = SLOT_BY_KEY[i];
        match st.slots.pick(slot) {
            Some(item) => {
                let result = weapons::equip(base, item);
                let name = if item.is_some() { "arma" } else { "desarmado" };
                log_line(format_args!(
                    "tecla {key} -> slot {slot} ({name}): equipar={result:?} activo={}",
                    st.slots.active
                ));
            }
            None => log_line(format_args!("tecla {key} -> slot {slot}: ranura vacia")),
        }
    }
}

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {
        core::hint::spin_loop();
    }
}
