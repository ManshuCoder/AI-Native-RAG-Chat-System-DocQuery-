# UI/UX Polish Plan - Collapsible Sidebar & Premium Typography

This plan introduces a collapsible sidebar with smooth transitions, accessible group-hover tooltips, and premium typography tokens for dashboard metrics in DocQuery.

---

## 1. Scope of Proposed Modifications

The entire React SPA frontend resides in a single type-safe layout file:
* **[App.tsx](file:///d:/Full%20Stack%20Assignment/frontend/src/App.tsx)**:
  - Add stateful `isSidebarCollapsed` toggle.
  - Insert a toggle arrow button at the top-right of the sidebar.
  - Re-adjust the sidebar container CSS dynamically based on collapse state (switching width from `w-64` to `w-16` with transition timings).
  - Conditionally hide text nodes (Application title, nav item labels, user email/name details) when collapsed.
  - Append CSS tooltips to all navigation sidebar items utilizing standard Tailwind group-hover layout structures.
  - Add mono font tokens to metrics elements.

* **[index.css](file:///d:/Full%20Stack%20Assignment/frontend/src/index.css)**:
  - Enforce standard `:focus-visible` rings on all inputs and buttons.
  - Define utility classes for tooltip animation transitions if required.

---

## 2. Feature Specifications

### Feature A: Collapsible Sidebar
- **Toggle Arrow Button**: Placed in the sidebar header next to the logo. Clicking it toggles `isSidebarCollapsed`.
- **Transitions**: The sidebar uses Tailwind classes `transition-all duration-200 ease-out` to slide from width `w-64` to `w-16` (64px).
- **Hiding Text Nodes**: Text elements will wrap in a container with conditional class `isSidebarCollapsed ? 'opacity-0 w-0 scale-95 pointer-events-none' : 'opacity-100 w-auto scale-100'` alongside `transition-all duration-200`. This ensures a smooth fading layout effect without text wrapping artifacts during transition.

### Feature B: Group-Hover Tooltips
- Each navigation button will be wrapped in a container marked with the Tailwind `group` class.
- When `isSidebarCollapsed` is true, an absolute-positioned tooltip element will sit to the right of each navigation icon:
  ```html
  <div className="absolute left-16 px-2.5 py-1 bg-zinc-900 border border-zinc-800 text-zinc-100 rounded text-xs opacity-0 pointer-events-none group-hover:opacity-100 group-hover:translate-x-1 transition-all duration-150 z-50">
    Overview
  </div>
  ```
- This ensures that when a user hovers over the collapsed icon, the tooltip cleanly projects into the main view panel with a slight slide animation.

### Feature C: Typography Refinements
- **Font-Family System**: Integrate secondary Geist Mono / JetBrains Mono font declarations for numeric displays in the overview metrics dashboard to highlight vector counts, segment counters, and file tallies.
- **Access Focus Rings**: Attach `focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 outline-none` to all interactive panels, file inputs, list rows, and sidebar buttons.
