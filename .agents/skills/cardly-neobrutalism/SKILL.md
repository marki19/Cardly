---
name: cardly-neobrutalism
description: >-
  Cardly's Neo-Brutalism design system for React Native (Expo). Activate this 
  skill when building any new screen, component, or UI element for Cardly. 
  Contains the exact design tokens, shadow patterns, card anatomy, typography 
  rules, color palette, interaction states, and component recipes used across 
  the app. Reference images are in the resources/ directory.
---

# Cardly Neo-Brutalism Design System

> **When to use**: Activate whenever you're creating or modifying any UI in the 
> Cardly Expo app. This skill is the single source of truth for how every 
> component should look and behave.

## Visual References

Reference screenshots are stored in `resources/`:
- `ref_collections_screen.png` — The inspiration app (folder tabs, collection grid, search bar, FAB)
- `ref_neobrutalism_ui_library.png` — The Neo Brutalism UI Component Library reference (bold borders, hard shadows, vibrant colors)
- `ref_tokens_screen.png` — Cardly's Tokens/AI Usage screen (colored stat cards, donut ring, streak badge)

---

## 1. Core Design Principles

| Principle | Rule |
|---|---|
| **Bold borders** | Every interactive or container element has a solid `3px` border (or `2.5px` for smaller items). Color = `theme.border` (defaults to `#000`). |
| **Hard offset shadows** | Shadows are **not blurred**. They are a solid `View` positioned `top: 4, left: 4, right: -4, bottom: -4` behind the main element with `backgroundColor: theme.border`. |
| **Flat, vibrant fills** | No gradients inside cards. Use solid, vibrant pastel fills from the palette. |
| **Chunky typography** | `fontWeight: '900'` for headings, `'800'` for labels, `'700'` for body, `'600'` for meta text. Negative letter-spacing on large text (`letterSpacing: -1` to `-2`). |
| **Tactile press feedback** | On press, elements translate `+4px` on both X and Y axes, visually "pushing into" the shadow: `transform: [{ translateX: 4 }, { translateY: 4 }]`. |
| **Warm, papery backgrounds** | Default background is `#FFFDF9` (warm white), not pure `#FFF`. |

---

## 2. Theme System (`ThemePalette`)

All colors come from the `ThemePalette` interface. Never hardcode colors 
outside this system.

```typescript
interface ThemePalette {
  id: string;
  name: string;
  primary: string;       // Background color (e.g. '#FFFDF9')
  accent: string;        // Highlight color (e.g. '#FFE9A6' yellow)
  border: string;        // Solid border color (usually '#000000')
  text: string;          // Primary text color
  textSecondary: string; // Secondary/meta text color
}
```

### Available Palettes

| ID | Name | Primary | Accent | Border |
|---|---|---|---|---|
| `default` | Default | `#FFFDF9` | `#FFE9A6` | `#000000` |
| `bubblegum` | Bubblegum | `#FFEBF0` | `#FF6B8B` | `#000000` |
| `ocean` | Ocean | `#E8F8F5` | `#4ECDC4` | `#000000` |
| `lavender` | Lavender | `#F4F0FF` | `#B19BFF` | `#000000` |
| `tangerine` | Tangerine | `#FFF5E6` | `#FF9F1C` | `#000000` |
| `sunset` | Sunset | `#FFF1F0` | `#FF6F61` | `#000000` |

### Accent Color Palette (for cards, badges, icons)

| Name | Color | Typical Use |
|---|---|---|
| Teal/Mint | `#4ECDC4` | Success, stats, online |
| Yellow | `#FFD166` / `#FFE9A6` | Accent buttons, highlights, active states |
| Green | `#C1FF9B` / `#B8E986` | Success badges, positive stats |
| Pink | `#FF9EBB` / `#FF6B8B` | Alerts, destructive, featured |
| Purple | `#B19BFF` / `#9370DB` | Info, secondary accent |
| Orange | `#FF9F1C` | Warning, attention |

### Folder Color Pairs (color + tabColor)

```typescript
const FOLDER_COLORS = [
  { color: '#4ECDC4', tabColor: '#3BB78F' },
  { color: '#FFE9A6', tabColor: '#FFD166' },
  { color: '#C1FF9B', tabColor: '#A0D878' },
  { color: '#FF9EBB', tabColor: '#FF6B8B' },
  { color: '#B19BFF', tabColor: '#9370DB' },
];
```

---

## 3. Shadow Pattern (THE core pattern)

Every card, button, modal, and input uses this exact pattern. **Never use 
`boxShadow` or `elevation` for the primary shadow effect.**

### Implementation (React Native `View` stacking)

```tsx
// Wrapper holds both shadow and content
<View style={styles.cardWrapper}>
  {/* Shadow — positioned BEHIND the card */}
  <View style={styles.cardShadow} />
  
  {/* Content — sits on top */}
  <Pressable 
    style={({pressed}) => [
      styles.cardContent, 
      pressed && styles.pressedEffect
    ]}
  >
    {/* ... children ... */}
  </Pressable>
</View>
```

### Shadow StyleSheet

```typescript
cardWrapper: {
  position: 'relative',
  marginBottom: 20,
},
cardShadow: {
  position: 'absolute',
  top: 4,           // Offset down
  left: 4,          // Offset right  
  right: -4,        // Extends past right edge
  bottom: -4,       // Extends past bottom edge
  backgroundColor: theme.border,  // Solid color, usually #000
  borderRadius: 12,               // Match the content's borderRadius
},
cardContent: {
  backgroundColor: theme.primary,
  borderWidth: 3,
  borderColor: theme.border,
  borderRadius: 12,
  padding: 15,
},
pressedEffect: {
  transform: [{ translateX: 4 }, { translateY: 4 }],
  // This makes the card "sink into" its shadow on press
},
```

### Shadow Offset Sizes

| Component Size | Shadow Offset | Border Width | Border Radius |
|---|---|---|---|
| Large card (folder, modal) | `4px` | `3-4px` | `12px` |
| Medium card (stat card, file row) | `4px` | `2.5-3px` | `8-14px` |
| Small button (icon btn, chip) | `3px` | `2-3px` | `8px` |
| Tiny badge | `2px` | `2px` | `6px` |

---

## 4. Component Recipes

### 4.1 Icon Button (Settings, Back, Sort)

```tsx
<View style={styles.iconBtnWrapper}>
  <View style={styles.iconBtnShadow} />
  <Pressable 
    style={({pressed}) => [styles.iconBtn, pressed && styles.pressedEffect]}
    onPress={onPress}
  >
    <Feather name="settings" size={20} color={theme.text} />
  </Pressable>
</View>
```

```typescript
iconBtnWrapper: { position: 'relative', width: 44, height: 44 },
iconBtnShadow: {
  position: 'absolute', top: 4, left: 4, right: -4, bottom: -4,
  backgroundColor: theme.border, borderRadius: 8,
},
iconBtn: {
  width: 44, height: 44,
  backgroundColor: theme.primary,
  borderWidth: 3, borderColor: theme.border, borderRadius: 8,
  justifyContent: 'center', alignItems: 'center',
},
```

### 4.2 Folder Card (Grid Item)

The folder card has a distinctive **tab** element that sticks up from the top, 
mimicking a physical file folder tab.

```tsx
<View style={styles.cardWrapper}>
  <View style={styles.cardShadow} />
  <Pressable style={({pressed}) => [styles.cardPressable, pressed && styles.pressedEffect]}>
    {/* Tab — sits above the card body */}
    <View style={[styles.cardTab, { backgroundColor: item.tabColor }]} />
    {/* Card body */}
    <View style={[styles.cardMain, { backgroundColor: theme.primary }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.iconBox, { backgroundColor: item.color }]}>
          <Feather name={item.icon} size={20} color={theme.text} />
        </View>
        <Text style={styles.cardCountText}>{count} files</Text>
      </View>
      <Text style={styles.cardTitle}>{item.title}</Text>
    </View>
  </Pressable>
</View>
```

```typescript
cardTab: {
  position: 'absolute', top: -12, left: 10,
  width: 60, height: 24,
  borderWidth: 3, borderColor: theme.border,
  borderBottomWidth: 0,
  borderTopLeftRadius: 8, borderTopRightRadius: 8,
  zIndex: 1,
},
cardMain: {
  flex: 1, borderWidth: 3, borderColor: theme.border,
  borderRadius: 12, padding: 15, zIndex: 2, minHeight: 120,
  justifyContent: 'space-between',
},
iconBox: {
  width: 36, height: 36, borderWidth: 2, borderColor: theme.border,
  borderRadius: 8, justifyContent: 'center', alignItems: 'center',
},
```

### 4.3 Search Input

```tsx
<View style={styles.inputWrapper}>
  <View style={styles.inputShadow} />
  <View style={styles.inputContainer}>
    <Feather name="search" size={20} color={theme.textSecondary} />
    <TextInput
      style={styles.input}
      placeholder="Search collections..."
      placeholderTextColor={theme.textSecondary}
    />
  </View>
</View>
```

```typescript
inputWrapper: { flex: 1, position: 'relative', marginRight: 15, height: 56 },
inputShadow: {
  position: 'absolute', top: 4, left: 4, right: -4, bottom: -4,
  backgroundColor: theme.border, borderRadius: 8,
},
inputContainer: {
  flexDirection: 'row', alignItems: 'center',
  backgroundColor: theme.primary,
  borderWidth: 3, borderColor: theme.border, borderRadius: 8,
  paddingHorizontal: 15, height: 56,
},
input: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.text },
```

### 4.4 Primary Action Button (FAB / Add Button)

The `+` button uses a **filled accent color**, not the theme primary:

```typescript
addBtn: {
  width: 56, height: 56,
  backgroundColor: '#FFD166',   // Accent fill, NOT theme.primary
  borderWidth: 3, borderColor: theme.border, borderRadius: 8,
  justifyContent: 'center', alignItems: 'center',
},
```

### 4.5 Modal / Dialog

```typescript
modalOverlay: {
  flex: 1, backgroundColor: 'rgba(0,0,0,0.4)',
  justifyContent: 'center', alignItems: 'center', padding: 20,
},
modalContent: {
  width: '100%', maxWidth: 400,
  backgroundColor: '#FFFDF9',
  borderWidth: 4, borderColor: '#000',
  padding: 20,
  // Shadow on web:
  boxShadow: '8px 8px 0px #000',
  elevation: 10,
},
```

### 4.6 Settings Sidebar Menu Item

```tsx
<View style={{ position: 'relative', marginBottom: 20 }}>
  <View style={[styles.cardShadow, { borderRadius: 8 }]} />
  <Pressable style={({pressed}) => [styles.sidebarItemCard, pressed && styles.pressedEffect]}>
    <View style={[styles.sidebarIconBox, { backgroundColor: item.color }]}>
      <Feather name={item.icon} size={20} color="#000" />
    </View>
    <Text style={styles.sidebarItemText}>{item.label}</Text>
    <Feather name="chevron-right" size={20} color="#000" />
  </Pressable>
</View>
```

```typescript
sidebarItemCard: {
  flexDirection: 'row', alignItems: 'center',
  backgroundColor: '#FFF',
  borderWidth: 3, borderColor: '#000', borderRadius: 8,
  padding: 15,
},
sidebarIconBox: {
  width: 36, height: 36, borderRadius: 8,
  borderWidth: 2, borderColor: '#000',
  justifyContent: 'center', alignItems: 'center',
},
sidebarItemText: {
  flex: 1, fontSize: 18, fontWeight: '900',
  color: '#000', marginLeft: 15,
},
```

### 4.7 Stat Card (TokensScreen pattern)

Full-width or half-width colored cards with an icon badge, large value, and 
label. Used in the Tokens/AI Usage screen.

```tsx
<View style={[styles.statCard, { backgroundColor: '#B19BFF' }]}>
  <View style={[styles.statCardShadow, { backgroundColor: theme.border }]} />
  {/* Icon in a circular badge */}
  <View style={styles.statIconBadge}>
    <Feather name="credit-card" size={20} color={theme.text} />
  </View>
  {/* Content */}
  <Text style={styles.statLabel}>Available Balance</Text>
  <Text style={styles.statValue}>$1,000</Text>
</View>
```

```typescript
statCard: {
  borderRadius: 16, borderWidth: 3, borderColor: theme.border,
  padding: 20, position: 'relative',
},
statCardShadow: {
  position: 'absolute', top: 4, left: 0, right: -4, bottom: -4,
  borderRadius: 16, zIndex: -1,
},
statIconBadge: {
  width: 40, height: 40, borderRadius: 20,
  borderWidth: 2.5, borderColor: theme.border,
  backgroundColor: theme.primary,
  justifyContent: 'center', alignItems: 'center',
  marginBottom: 10,
},
statLabel: { fontSize: 14, fontWeight: '700', color: theme.text },
statValue: { fontSize: 36, fontWeight: '900', letterSpacing: -2, color: theme.text },
```

---

## 5. Typography Scale

| Level | Size | Weight | Letter Spacing | Example |
|---|---|---|---|---|
| App Title / Hero | `42px` | `900` | `-1` to `-2` | "Review now. Master anytime." |
| Screen Title | `20-24px` | `900` | `-0.5` | "Tracking Balance" |
| Section Title | `18-20px` | `900` | `0` | "My Collections" |
| Card Title | `16px` | `800` | `0` | Folder name |
| Body Text | `14-16px` | `600-700` | `0` | Descriptions, values |
| Meta / Caption | `11-12px` | `600-700` | `0` | "3 files", timestamps |
| Badge Text | `11px` | `900` | `0` | "ADMIN", "NEW" |

---

## 6. Bottom Navigation

The bottom nav uses a **notch bubble** pattern — the active tab icon floats 
upward into a yellow circle that emerges from the nav bar's top border.

Key tokens:
- Nav bar height: `80px` + safe area padding
- Border: `borderTopWidth: 4, borderColor: '#000'`
- Background: `#FFFDF9`
- Active indicator: `#FFE9A6` circle (`56x56`, `borderRadius: 28`, `borderWidth: 4`)
- Active icon translates `Y: -38px` above the bar
- Icon set: `@expo/vector-icons` → `Feather`

---

## 7. Interaction Patterns

### Press States
```typescript
// Standard press — translate into the shadow
pressedEffect: {
  transform: [{ translateX: 4 }, { translateY: 4 }],
},

// Lighter press (nav buttons)
pressedNavEffect: {
  transform: [{ translateY: 4 }],
},

// Scale press (small items like color circles)
pressedScale: {
  transform: [{ scale: 0.9 }],
},
```

### Animations
- Use `react-native-reanimated` for all animations
- `Easing.out(Easing.cubic)` for smooth deceleration
- `duration: 150` for micro-interactions, `300` for overlays/transitions
- Sidebar: `Animated.timing` with `translateX` from `-SIDEBAR_WIDTH` to `0`

---

## 8. Icon System

All icons use `@expo/vector-icons` → `Feather` icon set.

Common icon mappings:
| Purpose | Icon |
|---|---|
| Settings | `settings` |
| Back | `arrow-left` |
| Add | `plus` |
| Search | `search` |
| Close | `x` |
| Folder | `folder` |
| File | `file-text` |
| Profile | `user` |
| Inbox | `mail` |
| Alerts | `bell` |
| Tokens/Usage | `pie-chart` |
| Sort/Filter | `filter` |
| Admin | `shield` |
| Credits | `credit-card` |
| Streak | `zap` |
| Notifications | `bell` |
| Data/Storage | `hard-drive` |
| About | `info` |
| Chevron Right | `chevron-right` |
| Logout | `log-out` |

---

## 9. Layout Rules

| Rule | Value |
|---|---|
| Page padding | `20px` |
| Grid gap | `15px` |
| Card inner padding | `15-20px` |
| Section spacing | `20-30px` |
| Bottom padding (for nav clearance) | `100px` |
| Max content width (desktop) | `700px` |
| Cards per row (mobile portrait) | 2 (each `~47%` width) |
| Border radius — large | `12-16px` |
| Border radius — medium | `8px` |
| Border radius — pill / circle | `full` (e.g. `borderRadius: 22` for 44px buttons) |

---

## 10. Anti-Patterns (NEVER DO)

1. **No blurred/soft shadows** — Always use the hard offset `View` shadow pattern
2. **No gradients** — Use flat, solid fills
3. **No pure white (`#FFFFFF`) backgrounds** — Use `#FFFDF9` or theme.primary
4. **No thin (1px) borders** — Minimum `2px`, standard `3px`
5. **No system font weights below 600** — Everything is bold
6. **No opacity-based disabled states** — Use `theme.border + '44'` color mixing
7. **No native `elevation` as the sole shadow** — Always pair with the `View` shadow pattern
8. **No `react-native` `Animated`** — Use `react-native-reanimated`
9. **No inline hex colors in JSX** — Use `theme.*` or the named accent palette above
