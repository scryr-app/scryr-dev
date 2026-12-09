# Map color tokens

The seven presets expose 123 distinct CSS color properties on the document root. A dash indicates that the preset omits that material or light. Each card overrides the root value of `--card-background` with its rendered surface tint.

## Cards

| Token                         | Industrial Forest | Luminous Crystal      | Scholarly Grimoire   | Celestial Observatory | Porcelain Reverie      | Sunken Sanctuary    | Velvet Oracle           |
| ----------------------------- | ----------------- | --------------------- | -------------------- | --------------------- | ---------------------- | ------------------- | ----------------------- |
| `--card-action`               | `#285e51`         | `#a792ff`             | `#d8b273`            | `#eccd84`             | `#255c90`              | `#8dd2c4`           | `#655171`               |
| `--card-action-text`          | `#f6fff9`         | `#24114f`             | `#352113`            | `#281f13`             | `#f7fbff`              | `#0c302e`           | `#fff4fb`               |
| `--card-background`           | `#FFF0E6`         | `#111827`             | `#2b2118`            | `#0b1830`             | `#fffaf0`              | `#084764`           | `#faf5ff`               |
| `--card-inset`                | `#ffffff55`       | `rgba(23,16,32,0.35)` | `rgba(20,14,9,0.16)` | `rgba(3,10,30,0.35)`  | `rgba(22,58,103,0.07)` | `rgba(2,24,29,0.3)` | `rgba(126,111,62,0.08)` |
| `--card-link`                 | `#102350`         | `#cebbff`             | `#d9c8ff`            | `#f0cf86`             | `#194e88`              | `#a9e0d8`           | `#295568`               |
| `--card-muted`                | `#1c2430`         | `#dcd5eb`             | `#e1d2b5`            | `#b9c4d8`             | `#435165`              | `#b3d2cb`           | `#424d39`               |
| `--card-status-alert`         | `#f7ebd5`         | `#48320b`             | `#573b19`            | `#533f23`             | `#f7ecd4`              | `#503c1f`           | `#f4e9d1`               |
| `--card-status-alert-text`    | `#53390a`         | `#ffcf73`             | `#fce1a0`            | `#ffe0a3`             | `#705014`              | `#ffe0a3`           | `#724d18`               |
| `--card-status-critical`      | `#f7dae0`         | `#57244c`             | `#5c2537`            | `#53233f`             | `#f6e0ec`              | `#56273c`           | `#f3dfeb`               |
| `--card-status-critical-text` | `#841e3a`         | `#ffbcf0`             | `#ffb5ca`            | `#ffc1e6`             | `#842d58`              | `#ffc4d7`           | `#793150`               |
| `--card-status-error`         | `#fae4de`         | `#56252c`             | `#532e24`            | `#552e31`             | `#f9e4e4`              | `#542f31`           | `#f6e3da`               |
| `--card-status-error-text`    | `#70221a`         | `#ffc1b6`             | `#ffc0a5`            | `#ffc6bc`             | `#883d41`              | `#ffcbbb`           | `#873d35`               |
| `--card-status-info`          | `#dfebf7`         | `#202f62`             | `#35304b`            | `#243c5e`             | `#e1edfb`              | `#153a4c`           | `#e1edf0`               |
| `--card-status-info-text`     | `#244d72`         | `#c4d3ff`             | `#e3d1f9`            | `#d0e1fc`             | `#244f85`              | `#bae5f4`           | `#355563`               |
| `--card-status-success`       | `#dceee2`         | `#103a33`             | `#244438`            | `#183c37`             | `#e2efe6`              | `#143e37`           | `#e4ecdc`               |
| `--card-status-success-text`  | `#10422f`         | `#9ef6cd`             | `#d3edb5`            | `#b4ebc9`             | `#13543b`              | `#b3eed2`           | `#395645`               |
| `--card-text`                 | `#18212b`         | `#f4efff`             | `#fff5df`            | `#f5f0d8`             | `#183a67`              | `#e7f5ec`           | `#353b34`               |
| `--metric-series`             | `#102350`         | `#cebbff`             | `#eac788`            | `#f0cf86`             | `#194e88`              | `#a9e0d8`           | `#295568`               |
| `--setting-edge-color`        | `#102350`         | `#cebbff`             | `#d9c8ff`            | `#f0cf86`             | `#194e88`              | `#a9e0d8`           | `#295568`               |
| `--test-error`                | `#53390a`         | `#ffcf73`             | `#fce1a0`            | `#ffe0a3`             | `#705014`              | `#ffe0a3`           | `#724d18`               |
| `--test-failed`               | `#70221a`         | `#ffc1b6`             | `#ffc0a5`            | `#ffc6bc`             | `#883d41`              | `#ffcbbb`           | `#873d35`               |
| `--test-passed`               | `#10422f`         | `#9ef6cd`             | `#d3edb5`            | `#b4ebc9`             | `#13543b`              | `#b3eed2`           | `#395645`               |
| `--test-skipped`              | `#1c2430`         | `#dcd5eb`             | `#e1d2b5`            | `#b9c4d8`             | `#435165`              | `#b3d2cb`           | `#424d39`               |

## Controls

The title bar and dock use their own fixed palette in `src/theme/ToolbarGlass.module.css`. The floating surface uses `--glass-floating-surface` for the base tint, `--glass-reflection` and `--glass-rim` for reflected light, and `--glass-bevel` and `--glass-elevation-shadow` for depth. Their menus inherit the toolbar palette. Reduced-transparency mode uses a solid surface. The table below lists document-level control colors.

| Token                   | Industrial Forest                          | Luminous Crystal                           | Scholarly Grimoire                         | Celestial Observatory                      | Porcelain Reverie                          | Sunken Sanctuary                           | Velvet Oracle                              |
| ----------------------- | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ |
| `--accent`              | `color-mix(in srgb, #386245 8%, #f7f4e9)`  | `color-mix(in srgb, #c3a0ff 8%, #141020)`  | `color-mix(in srgb, #e2c084 8%, #272119)`  | `color-mix(in srgb, #d8b66d 8%, #071225)`  | `color-mix(in srgb, #725828 8%, #fffaf0)`  | `color-mix(in srgb, #83dfd0 8%, #09343b)`  | `color-mix(in srgb, #77591e 8%, #fcf8ff)`  |
| `--accent-foreground`   | `#293a2e`                                  | `#e9e1ff`                                  | `#f3e5c8`                                  | `#edf2e7`                                  | `#17385f`                                  | `#e1f3eb`                                  | `#32183f`                                  |
| `--background`          | `#f7f4e9`                                  | `#141020`                                  | `#272119`                                  | `#071225`                                  | `#fffaf0`                                  | `#09343b`                                  | `#fcf8ff`                                  |
| `--border`              | `color-mix(in srgb, #293a2e 28%, #f7f4e9)` | `color-mix(in srgb, #e9e1ff 28%, #141020)` | `color-mix(in srgb, #f3e5c8 28%, #272119)` | `color-mix(in srgb, #edf2e7 28%, #071225)` | `color-mix(in srgb, #17385f 28%, #fffaf0)` | `color-mix(in srgb, #e1f3eb 28%, #09343b)` | `color-mix(in srgb, #32183f 28%, #fcf8ff)` |
| `--chrome-shadow`       | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         | `rgb(0 0 0 / 22%)`                         |
| `--destructive`         | `#70221a`                                  | `#ffc1b6`                                  | `#ffc0a5`                                  | `#ffc6bc`                                  | `#883d41`                                  | `#ffcbbb`                                  | `#873d35`                                  |
| `--destructive-surface` | `#fae4de`                                  | `#56252c`                                  | `#532e24`                                  | `#552e31`                                  | `#f9e4e4`                                  | `#542f31`                                  | `#f6e3da`                                  |
| `--foreground`          | `#293a2e`                                  | `#e9e1ff`                                  | `#f3e5c8`                                  | `#edf2e7`                                  | `#17385f`                                  | `#e1f3eb`                                  | `#32183f`                                  |
| `--input`               | `#515c4f`                                  | `#a89cc0`                                  | `#c5b599`                                  | `#98a8c1`                                  | `#515d6c`                                  | `#a2c6c0`                                  | `#6c5678`                                  |
| `--muted-foreground`    | `color-mix(in srgb, #515c4f 72%, #293a2e)` | `color-mix(in srgb, #a89cc0 72%, #e9e1ff)` | `color-mix(in srgb, #c5b599 72%, #f3e5c8)` | `color-mix(in srgb, #98a8c1 72%, #edf2e7)` | `color-mix(in srgb, #515d6c 72%, #17385f)` | `color-mix(in srgb, #a2c6c0 72%, #e1f3eb)` | `color-mix(in srgb, #6c5678 72%, #32183f)` |
| `--popover`             | `#f7f4e9`                                  | `#141020`                                  | `#272119`                                  | `#071225`                                  | `#fffaf0`                                  | `#09343b`                                  | `#fcf8ff`                                  |
| `--popover-foreground`  | `#293a2e`                                  | `#e9e1ff`                                  | `#f3e5c8`                                  | `#edf2e7`                                  | `#17385f`                                  | `#e1f3eb`                                  | `#32183f`                                  |
| `--primary`             | `#285e51`                                  | `#a792ff`                                  | `#d8b273`                                  | `#eccd84`                                  | `#255c90`                                  | `#8dd2c4`                                  | `#655171`                                  |
| `--primary-foreground`  | `#f6fff9`                                  | `#24114f`                                  | `#352113`                                  | `#281f13`                                  | `#f7fbff`                                  | `#0c302e`                                  | `#fff4fb`                                  |
| `--ring`                | `color-mix(in srgb, #386245 78%, #293a2e)` | `color-mix(in srgb, #c3a0ff 78%, #e9e1ff)` | `color-mix(in srgb, #e2c084 78%, #f3e5c8)` | `color-mix(in srgb, #d8b66d 78%, #edf2e7)` | `color-mix(in srgb, #725828 78%, #17385f)` | `color-mix(in srgb, #83dfd0 78%, #e1f3eb)` | `color-mix(in srgb, #77591e 78%, #32183f)` |
| `--selection-surface`   | `color-mix(in srgb, #386245 14%, #f7f4e9)` | `color-mix(in srgb, #c3a0ff 14%, #141020)` | `color-mix(in srgb, #e2c084 14%, #272119)` | `color-mix(in srgb, #d8b66d 14%, #071225)` | `color-mix(in srgb, #725828 14%, #fffaf0)` | `color-mix(in srgb, #83dfd0 14%, #09343b)` | `color-mix(in srgb, #77591e 14%, #fcf8ff)` |
| `--warning`             | `#53390a`                                  | `#ffcf73`                                  | `#fce1a0`                                  | `#ffe0a3`                                  | `#705014`                                  | `#ffe0a3`                                  | `#724d18`                                  |
| `--warning-surface`     | `#f7ebd5`                                  | `#48320b`                                  | `#573b19`                                  | `#533f23`                                  | `#f7ecd4`                                  | `#503c1f`                                  | `#f4e9d1`                                  |

## Editor

| Token                  | Industrial Forest         | Luminous Crystal            | Scholarly Grimoire          | Celestial Observatory       | Porcelain Reverie          | Sunken Sanctuary            | Velvet Oracle              |
| ---------------------- | ------------------------- | --------------------------- | --------------------------- | --------------------------- | -------------------------- | --------------------------- | -------------------------- |
| `--editor-accent`      | `#386245`                 | `#c3a0ff`                   | `#e2c084`                   | `#d8b66d`                   | `#725828`                  | `#83dfd0`                   | `#77591e`                  |
| `--editor-active-line` | `rgba(90,130,68,0.07)`    | `rgba(177,126,242,0.08)`    | `rgba(207,173,105,0.08)`    | `rgba(130,160,204,0.09)`    | `rgba(37,91,148,0.055)`    | `rgba(91,190,175,0.075)`    | `rgba(146,112,181,0.075)`  |
| `--editor-background`  | `#f7f4e9`                 | `#141020`                   | `#272119`                   | `#071225`                   | `#fffaf0`                  | `#09343b`                   | `#fcf8ff`                  |
| `--editor-comment`     | `rgba(81, 93, 67, 0.97)`  | `rgba(168, 157, 184, 0.97)` | `rgba(180, 187, 155, 0.97)` | `rgba(154, 168, 189, 0.97)` | `rgba(83, 94, 85, 0.97)`   | `rgba(165, 200, 177, 0.97)` | `rgba(106, 87, 117, 0.97)` |
| `--editor-function`    | `rgba(103, 83, 56, 0.97)` | `rgba(182, 188, 255, 0.97)` | `rgba(221, 198, 155, 0.97)` | `rgba(217, 201, 144, 0.97)` | `rgba(122, 77, 114, 0.97)` | `rgba(221, 181, 199, 0.97)` | `rgba(84, 36, 95, 0.97)`   |
| `--editor-keyword`     | `rgba(135, 71, 47, 0.97)` | `rgba(206, 158, 255, 0.97)` | `rgba(228, 187, 126, 0.97)` | `rgba(231, 199, 127, 0.97)` | `rgba(31, 85, 146, 0.97)`  | `rgba(225, 184, 146, 0.97)` | `rgba(113, 59, 121, 0.97)` |
| `--editor-muted`       | `rgba(81, 92, 79, 0.97)`  | `rgba(168, 156, 192, 0.97)` | `rgba(197, 181, 153, 0.97)` | `rgba(152, 168, 193, 0.97)` | `rgba(81, 93, 108, 0.97)`  | `rgba(162, 198, 192, 0.97)` | `rgba(108, 86, 120, 0.97)` |
| `--editor-number`      | `rgba(126, 79, 32, 0.97)` | `rgba(244, 191, 139, 0.97)` | `rgba(226, 170, 149, 0.97)` | `rgba(232, 173, 120, 0.97)` | `rgba(126, 83, 36, 0.97)`  | `rgba(239, 189, 128, 0.97)` | `rgba(120, 90, 34, 0.97)`  |
| `--editor-operator`    | `rgba(77, 93, 82, 0.97)`  | `rgba(216, 180, 239, 0.97)` | `rgba(203, 183, 216, 0.97)` | `rgba(186, 201, 220, 0.97)` | `rgba(109, 88, 48, 0.97)`  | `rgba(180, 200, 223, 0.97)` | `rgba(114, 91, 48, 0.97)`  |
| `--editor-panel`       | `rgba(247,244,233,0.92)`  | `rgba(20,16,32,0.9)`        | `rgba(39,33,25,0.92)`       | `rgba(7,18,37,0.93)`        | `rgba(255,250,240,0.94)`   | `rgba(9,52,59,0.93)`        | `rgba(252,248,255,0.94)`   |
| `--editor-selection`   | `rgba(90,130,68,0.22)`    | `rgba(177,126,242,0.26)`    | `rgba(207,173,105,0.24)`    | `rgba(216,182,109,0.24)`    | `rgba(37,91,148,0.18)`     | `rgba(91,190,175,0.22)`     | `rgba(146,112,181,0.2)`    |
| `--editor-string`      | `rgba(59, 98, 43, 0.97)`  | `rgba(158, 219, 209, 0.97)` | `rgba(189, 204, 156, 0.97)` | `rgba(168, 215, 207, 0.97)` | `rgba(58, 99, 84, 0.97)`   | `rgba(143, 224, 189, 0.97)` | `rgba(112, 83, 133, 0.97)` |
| `--editor-text`        | `rgba(41, 58, 46, 0.97)`  | `rgba(233, 225, 255, 0.97)` | `rgba(243, 229, 200, 0.97)` | `rgba(237, 242, 231, 0.97)` | `rgba(23, 56, 95, 0.97)`   | `rgba(225, 243, 235, 0.97)` | `rgba(50, 24, 63, 0.97)`   |
| `--editor-type`        | `rgba(48, 96, 105, 0.97)` | `rgba(145, 215, 242, 0.97)` | `rgba(169, 200, 196, 0.97)` | `rgba(157, 189, 232, 0.97)` | `rgba(46, 95, 133, 0.97)`  | `rgba(128, 203, 234, 0.97)` | `rgba(110, 81, 145, 0.97)` |

## Diagram

| Token                  | Industrial Forest | Luminous Crystal | Scholarly Grimoire | Celestial Observatory | Porcelain Reverie | Sunken Sanctuary | Velvet Oracle |
| ---------------------- | ----------------- | ---------------- | ------------------ | --------------------- | ----------------- | ---------------- | ------------- |
| `--diagram-background` | `#FFFBF5`         | `#080611`        | `#191611`          | `#030a18`             | `#f8f4ea`         | `#031d37`        | `#eee6f4`     |
| `--diagram-label`      | `#FFFFFF`         | `#FFFFFF`        | `#fff0cf`          | `#f5efd8`             | `#183a67`         | `#e5f2e9`        | `#32183f`     |
| `--diagram-surface`    | `#FFF0E6`         | `#111827`        | `#2b2118`          | `#0b1830`             | `#fffaf0`         | `#084764`        | `#faf5ff`     |

## Blocks

| Token             | Industrial Forest | Luminous Crystal | Scholarly Grimoire | Celestial Observatory | Porcelain Reverie | Sunken Sanctuary | Velvet Oracle |
| ----------------- | ----------------- | ---------------- | ------------------ | --------------------- | ----------------- | ---------------- | ------------- |
| `--block-fill-1`  | `#D4652A`         | `#D4652A`        | `#985f4c`          | `#ad8355`             | `#24528d`         | `#39a9a0`        | `#b38a3f`     |
| `--block-fill-2`  | `#5B8095`         | `#5B8095`        | `#4d727b`          | `#4e83b2`             | `#49779c`         | `#4f91bd`        | `#796092`     |
| `--block-fill-3`  | `#E8A630`         | `#E8A630`        | `#947846`          | `#e0c170`             | `#c5a04f`         | `#8cddd9`        | `#9270b5`     |
| `--block-fill-4`  | `#6B8C3F`         | `#6B8C3F`        | `#5c704f`          | `#6389a7`             | `#5e8292`         | `#28a99e`        | `#68416f`     |
| `--block-fill-5`  | `#6B574A`         | `#6B574A`        | `#75604b`          | `#70798b`             | `#777c85`         | `#7e82a8`        | `#8d769b`     |
| `--block-fill-6`  | `#9E3B30`         | `#9E3B30`        | `#96603d`          | `#9c5d72`             | `#82617e`         | `#527dc7`        | `#cfad65`     |
| `--block-fill-7`  | `#CC5566`         | `#CC5566`        | `#875361`          | `#c78891`             | `#b77975`         | `#72cddc`        | `#86516e`     |
| `--block-fill-8`  | `#8A9E6A`         | `#8A9E6A`        | `#75815b`          | `#88a2ae`             | `#799b91`         | `#79bda7`        | `#b69bca`     |
| `--block-fill-9`  | `#C47A3A`         | `#C47A3A`        | `#8a6649`          | `#d3a45f`             | `#527aae`         | `#427ac2`        | `#713b79`     |
| `--block-fill-10` | `#B5451B`         | `#B5451B`        | `#8a4c50`          | `#bd8550`             | `#315f9d`         | `#2995bc`        | `#54245f`     |

## Regions

| Token              | Industrial Forest | Luminous Crystal | Scholarly Grimoire | Celestial Observatory | Porcelain Reverie | Sunken Sanctuary | Velvet Oracle |
| ------------------ | ----------------- | ---------------- | ------------------ | --------------------- | ----------------- | ---------------- | ------------- |
| `--region-fill-1`  | `#F5CDB4`         | `#F5CDB4`        | `#b79d70`          | `#172b4c`             | `#e9edf1`         | `#286f78`        | `#d8c0df`     |
| `--region-fill-2`  | `#F2B89A`         | `#F2B89A`        | `#ad987a`          | `#1d3556`             | `#e7e5e2`         | `#347f91`        | `#e0cde9`     |
| `--region-fill-3`  | `#EDD0A8`         | `#EDD0A8`        | `#a8a28a`          | `#263b57`             | `#f1e8d8`         | `#267b9e`        | `#cec2e5`     |
| `--region-fill-4`  | `#C8E6A0`         | `#C8E6A0`        | `#a2aa8a`          | `#193f4e`             | `#e1ece7`         | `#2b8b78`        | `#d9c8df`     |
| `--region-fill-5`  | `#F0DFC0`         | `#F0DFC0`        | `#c0a271`          | `#3b3548`             | `#f2e9d1`         | `#388eaa`        | `#eadcbb`     |
| `--region-fill-6`  | `#F2C9A0`         | `#F2C9A0`        | `#b39a77`          | `#4b3d45`             | `#e8e1d7`         | `#396e9f`        | `#e3cda1`     |
| `--region-fill-7`  | `#F5B8B8`         | `#F5B8B8`        | `#b09483`          | `#373657`             | `#f0e0df`         | `#4e7eae`        | `#dec1d1`     |
| `--region-fill-8`  | `#EDB8C8`         | `#EDB8C8`        | `#a99891`          | `#253b5b`             | `#e8e0eb`         | `#3f7896`        | `#e3d4ef`     |
| `--region-fill-9`  | `#B8E0D8`         | `#B8E0D8`        | `#94a399`          | `#1f4558`             | `#deebec`         | `#2c8e91`        | `#d2c7e2`     |
| `--region-fill-10` | `#F5ECD0`         | `#F5ECD0`        | `#c4b18b`          | `#403d52`             | `#f1ecdf`         | `#3996a0`        | `#ddd0e5`     |

## Scene

Industrial Forest, Luminous Crystal, and Celestial Observatory use `--scene-label-light` for plain white block titles without an outline.

| Token                          | Industrial Forest        | Luminous Crystal | Scholarly Grimoire | Celestial Observatory | Porcelain Reverie | Sunken Sanctuary | Velvet Oracle |
| ------------------------------ | ------------------------ | ---------------- | ------------------ | --------------------- | ----------------- | ---------------- | ------------- |
| `--scene-card-frame`           | `#f7f4e9`                | `#141020`        | `#272119`          | `#071225`             | `#fffaf0`         | `#09343b`        | `#fcf8ff`     |
| `--scene-child-diagram-link`   | `#285e51`                | `#a792ff`        | `#d8b273`          | `#eccd84`             | `#255c90`         | `#8dd2c4`        | `#655171`     |
| `--scene-connection`           | `#1f2937`                | `#b974ff`        | `#d4b276`          | `#c9aa68`             | `#b4934f`         | `#79c9bd`        | `#b38a3f`     |
| `--scene-connection-label`     | `#293a2e`                | `#e9e1ff`        | `#f3e5c8`          | `#edf2e7`             | `#17385f`         | `#e1f3eb`        | `#32183f`     |
| `--scene-error`                | `#70221a`                | `#ffc1b6`        | `#ffc0a5`          | `#ffc6bc`             | `#883d41`         | `#ffcbbb`        | `#873d35`     |
| `--scene-floor-even`           | `rgba(255,255,255,0.72)` | `#12101c`        | `#302319`          | `#071329`             | `#f8f3e8`         | `#063f65`        | `#593565`     |
| `--scene-floor-odd`            | `rgba(232,233,237,0.72)` | `#14111f`        | `#3b2b1f`          | `#091831`             | `#eef1ee`         | `#086487`        | `#603c6c`     |
| `--scene-frame-glow`           | `#ffffff`                | `#f1d7b2`        | `#ffe9c5`          | `#fff0bd`             | `#fff8e9`         | `#c8fff0`        | `#fff0cc`     |
| `--scene-grid-major`           | `#dbeafe`                | `#826b9b`        | `#a58b57`          | `#b89a5d`             | `#315c91`         | `#83c7b8`        | `#e2c780`     |
| `--scene-grid-minor`           | `#f8fafc`                | `#665176`        | `#796746`          | `#526582`             | `#d8bd78`         | `#3b7471`        | `#b49bc9`     |
| `--scene-inner-wall-sheen`     | —                        | —                | —                  | —                     | —                 | —                | `#dcc1ef`     |
| `--scene-label-dark`           | `#000000`                | `#000000`        | `#000000`          | `#000000`             | `#000000`         | `#000000`        | `#000000`     |
| `--scene-label-light`          | `#ffffff`                | `#ffffff`        | `#ffffff`          | `#ffffff`             | `#ffffff`         | `#ffffff`        | `#ffffff`     |
| `--scene-light-fill-1`         | —                        | `#b7a1ff`        | `#b6c4cd`          | `#789bd8`             | `#c7dcf2`         | `#42b9bd`        | `#dfccf5`     |
| `--scene-light-fill-2`         | —                        | `#a9e7ff`        | `#fff1d9`          | `#d3b46f`             | —                 | `#79dcec`        | —             |
| `--scene-light-fill-3`         | —                        | —                | —                  | —                     | —                 | `#648fd1`        | —             |
| `--scene-light-ground`         | `#ffffff`                | `#44365c`        | `#483a2c`          | `#070d1b`             | `#c8d5df`         | `#05242c`        | `#53335f`     |
| `--scene-light-key`            | `#ffffff`                | `#f1d7b2`        | `#ffe9c5`          | `#fff0bd`             | `#fff8e9`         | `#c8fff0`        | `#fff0cc`     |
| `--scene-light-reflection-1`   | —                        | `#e9e1ff`        | `#e8af61`          | `#f4d590`             | `#ffffff`         | `#a9eee2`        | `#f5e3ac`     |
| `--scene-light-reflection-2`   | —                        | `#b5caff`        | —                  | —                     | —                 | —                | —             |
| `--scene-light-reflection-3`   | —                        | `#ffebd6`        | —                  | —                     | —                 | —                | —             |
| `--scene-light-sky`            | `#ffffff`                | `#ddd6ff`        | `#f5e8cd`          | `#7f9dce`             | `#fffdf5`         | `#8ee3da`        | `#f8edff`     |
| `--scene-material-highlight`   | `#ffffff`                | `#ffffff`        | `#ffffff`          | `#ffffff`             | `#ffffff`         | `#ffffff`        | `#ffffff`     |
| `--scene-material-neutral`     | `#ffffff`                | `#ffffff`        | `#ffffff`          | `#ffffff`             | `#ffffff`         | `#ffffff`        | `#ffffff`     |
| `--scene-material-shadow`      | `#000000`                | `#000000`        | `#000000`          | `#000000`             | `#000000`         | `#000000`        | `#000000`     |
| `--scene-moving-light`         | `#ffffff`                | `#b7a1ff`        | `#b6c4cd`          | `#789bd8`             | `#c7dcf2`         | `#42b9bd`        | `#dfccf5`     |
| `--scene-paper`                | —                        | —                | —                  | —                     | `#fffaf0`         | —                | `#faf7e9`     |
| `--scene-pulse-core`           | `#87472f`                | `#e9e1ff`        | `#f3e5c8`          | `#edf2e7`             | `#1f5592`         | `#e1f3eb`        | `#713b79`     |
| `--scene-pulse-halo`           | `#386245`                | `#c3a0ff`        | `#e2c084`          | `#d8b66d`             | `#725828`         | `#83dfd0`        | `#77591e`     |
| `--scene-region`               | `#f7f4e9`                | `#30243e`        | `#66543b`          | `#152647`             | `#f2eadc`         | `#09343b`        | `#ccb6de`     |
| `--scene-selection`            | `#386245`                | `#c3a0ff`        | `#e2c084`          | `#d8b66d`             | `#725828`         | `#83dfd0`        | `#77591e`     |
| `--scene-sign`                 | `#f7f4e9`                | `#21172d`        | `#302218`          | `#8f713c`             | `#174f91`         | `#09343b`        | `#593565`     |
| `--scene-sign-text`            | `#293a2e`                | `#e0cfef`        | `#dfc797`          | `#fff1c7`             | `#fff9e8`         | `#d5f8ff`        | `#faf0ff`     |
| `--scene-texture-depth`        | `#293a2e`                | `#141020`        | `#272119`          | `#071225`             | `#17385f`         | `#09343b`        | `#32183f`     |
| `--scene-texture-engraving`    | `#515c4f`                | `#dbd3ff`        | `#d2a95b`          | `#deb869`             | `#1e4d8b`         | `#83dfd0`        | `#77591e`     |
| `--scene-texture-fiber`        | `#293a2e`                | `#e9e1ff`        | `#f3e5c8`          | `#edf2e7`             | `#17385f`         | `#e1f3eb`        | `#efdeff`     |
| `--scene-texture-glaze`        | `#ffffff`                | `#ffffff`        | `#ffffff`          | `#ffffff`             | `#ffffff`         | `#ffffff`        | `#ffffff`     |
| `--scene-texture-glaze-edge`   | `#b7b7b7`                | `#b7b7b7`        | `#b7b7b7`          | `#b7b7b7`             | `#b7b7b7`         | `#80aaa7`        | `#b7b7b7`     |
| `--scene-texture-glaze-middle` | `#eeeeee`                | `#eeeeee`        | `#eeeeee`          | `#eeeeee`             | `#eeeeee`         | `#d9eeee`        | `#eeeeee`     |
| `--scene-texture-grain`        | `#515c4f`                | `#a89cc0`        | `#c5b599`          | `#98a8c1`             | `#515d6c`         | `#a2c6c0`        | `#6c5678`     |
| `--scene-texture-ornament`     | `#386245`                | `#c3a0ff`        | `#e2c084`          | `#d8b66d`             | `#725828`         | `#83dfd0`        | `#77591e`     |
| `--scene-texture-star`         | `#293a2e`                | `#e9e1ff`        | `#f3e5c8`          | `#edf2e7`             | `#17385f`         | `#e1f3eb`        | `#32183f`     |
| `--scene-texture-star-accent`  | `#87472f`                | `#ce9eff`        | `#e4bb7e`          | `#e7c77f`             | `#1f5592`         | `#e1b892`        | `#713b79`     |
| `--scene-texture-wave`         | `#99effa`                | `#99effa`        | `#99effa`          | `#99effa`             | `#99effa`         | `#99effa`        | `#99effa`     |
| `--scene-wall-sheen`           | —                        | —                | —                  | —                     | —                 | —                | `#dcc1ef`     |

## Card status aliases

`--status-background` and `--status-foreground` resolve to the selected badge tone inside a card. Their fallbacks are `--card-inset` and `--card-text`.
