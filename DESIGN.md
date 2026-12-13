---
name: 纸坞 (Zhiwu)
colors:
  primary: "#b55239"
  backgroundLight: "#fbf9f4"
  backgroundDark: "#0b0c0f"
  panelLight: "#ffffff"
  panelDark: "#12141a"
---

# Design System: 纸坞 (Zhiwu)

## 1. Philosophy
- **Full-Page Continuity:** Reject fragmented block editors. Every note is one calm, continuous sheet of paper.
- **Dual-Form PWA:** Built equally for Desktop PWA (3-column collapsible workspace: Sidebar + Paper + Outline) and Mobile PWA (clean fixed top bar with safe-area padding + smooth drawer + tactile bottom format dock).
- **Zero-Barrier Skins:** All themes and atmospheric skins are free, supporting seamless `跟随系统 / 白天 / 黑夜` switching with high-contrast semantic tokens and zero hardcoded dark/light classes.

## 2. Theme Architecture (`html[data-mode]` + `html[data-skin]`)
### Classic Morandi (5)
1. **朱砂暖纸 (`cinnabar` — Default):** Warm rice-paper light / obsidian ink dark, vermilion seal accent.
2. **雾蓝 (`mist`):** Calm haze blue.
3. **青石 (`cyber`):** Restrained slate teal.
4. **松烟 (`moss`):** Quiet botanical sage.
5. **藕灰 (`mauve`):** Soft smoked mauve.

### Atmospheric Skins (4 — Inspired by Host System, All Free)
6. **樱雾粉霞 (`sakura`):** Soft sakura-mist ambient gradient backdrop with translucent frosted panels.
7. **雾岚空间 (`celestial`):** Airy cerulean mist atmosphere with pill-rounded controls.
8. **极光晨雾 (`aurora`):** Crisp dawn blue-violet ambient wash with ice-blue accents.
9. **灰紫星谕 (`amethyst`):** Low-saturation Morandi amethyst dusk atmosphere.

## 3. Interaction Standards
- Unified `16px` (`rounded-2xl`) modal/panel radius and `12px` (`rounded-xl`) inner controls.
- Hairline `1px` semantic borders (`--border-subtle` / `--border-strong`), subtle elevation shadows, crisp `0.18s` transitions.
- Smart Markdown ergonomics: `Tab` inserts 2 spaces, `Enter` continues lists/checkboxes, `Cmd/Ctrl + K` opens instant search, `Cmd/Ctrl + S` syncs immediately, paste images directly into GitHub repo `assets/`.
