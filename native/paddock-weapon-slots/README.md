# Paddock Weapon Slots

Mod mínimo para GTA VI PC (build `1.0.2.1`, VODKA/LARP): añade **solo** las teclas de armas `1-6` usando la lógica de `weapons.rs` de [TrueKeys](https://github.com/fivenine/truekeys) (GPL-3.0-only, de fivenine / Night6767 y colaboradores), sin instalar el resto de TrueKeys.

## Qué hace

- Reutiliza de TrueKeys la lectura del inventario y la llamada a la función interna de equipar del juego, más el seguimiento de las selecciones propias del juego (rueda de armas, recogidas).
- Instala únicamente:
  1. un gancho en la primera consulta de fichero de UI del juego para arrancar cuando las tablas ya existen;
  2. los tres call sites de la función de equipar para seguir el arma en la mano;
  3. un tick por frame en la actualización de entrada del juego para leer las teclas `1-6`.
- **No** toca teclado/ratón, cámara, menús, mandos, iconos ni `bindings.ini`. VODKA/LARP sigue usando su propio modo de entrada y el F10 sigue guardando y aplicando los controles del port.
- No lee `truekeys.ini` ni escribe `truekeys-status.txt`; deja un `paddock-weapon-slots.log` pequeño junto al juego.

## Teclas

Mismo mapeo que el `truekeys.ini` que tenías (clases de arma de TrueKeys; pulsar otra vez la misma tecla cicla dentro de la clase):

| Tecla | Slot (`weapons::pick`) | Qué saca |
| --- | --- | --- |
| `1` | `3` | Armas cortas (pistola / sidearm) |
| `2` | `5` | Armas largas |
| `3` | `5` | Armas largas (cicla) |
| `4` | `3` | Armas cortas (cicla) |
| `5` | `2` | Cuerpo a cuerpo |
| `6` | `1` | Desarmado |

## Instalación

1. En la carpeta del juego (`...\game\`), conserva el loader original como `amd_fidelityfx_loader_xbox_original.dll` (TrueKeys ya lo dejó así con ese nombre).
2. Copia `paddock_weapon_slots.dll` como `amd_fidelityfx_loader_xbox.dll`.
3. Elimina los archivos de TrueKeys (`truekeys.ini*`, `truekeys-status.txt`, `truekeys*.log`, `truekeys-bindings-dump.tsv`, `input_icons_truekeys.gfx`).
4. Vuelve a activar el modo de teclado/ratón de VODKA en su `bindings.ini` (`Enabled = 1`, o quita la línea `# truekeys` que puso TrueKeys).

## Compilar

Requiere Rust 1.98.1 con el target `x86_64-pc-windows-msvc` (el `rust-toolchain.toml` lo gestiona). No hace falta Visual Studio ni Windows SDK: `.cargo/config.toml` usa `rust-lld` con `/NODEFAULTLIB`, `/ENTRY` y `/EXPORT`, y no hay build script.

```powershell
cargo build --release
# Resultado: target/x86_64-pc-windows-msvc/release/paddock_weapon_slots.dll
```

## Licencia y atribución

GPL-3.0-only (ver `LICENSE`, copiado de TrueKeys). `crates/host` y `crates/runtime/src/weapons.rs` / `peek.rs` proceden de TrueKeys 0.6.2 (`crates/host`, `crates/controls/src/weapons.rs`, `peek.rs`), con la adaptación mínima para este mod.
