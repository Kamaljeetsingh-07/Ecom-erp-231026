# ERP interface

The shared shell, controls and business screens use an ERP layout with compact
spacing, neutral surfaces, blue primary actions and distinct review/error states.
This is an adaptation for this application, not an SAP or Oracle component library.

## Using the workspace

- Navigation groups: Overview, Product workspace, Supply chain, Finance and Administration.
- Find a module in the sidebar or press Ctrl/Cmd+K to open the module switcher.
  Only modules available to the current user are offered.
- The header keeps the current company visible. Company switching and account
  actions continue to use the existing permission/session system.
- Appearance & density offers Light, Dark and System themes plus Compact and
  Comfortable desktop density. Preferences are saved in this browser.
- Touch screens and phone layouts use larger controls automatically. Below the
  desktop breakpoint navigation becomes a keyboard-accessible drawer.
- Tables keep horizontal scrolling inside the table, show record counts and
  removable filter indicators, and retain column visibility, export and selection.
  Frozen columns have cumulative offsets on desktop; phone tables can scroll
  fully to avoid the frozen identifier obscuring the remaining columns.
- Long plain-text cells are truncated in the compact grid with their full value
  available through the native hover title. Custom cells keep their own layout.
- Image approval indicators and admin-only SKU deletion remain intact.

## Conventions for further screens

- Use `bg-card`, `bg-background`, `text-foreground`, `text-muted-foreground`, and
  `border-border` instead of white/black surface colours.
- Use `ErpMetric` for summary values; reuse the shared Button, Input, Select,
  Dialog and DataGrid components. Native form fields still require visible labels.
- Keep financial values and identifiers aligned using tabular numerals. Show
  units/currency and distinguish missing values from zero.
- Use a short object/page heading, a clear primary action and secondary actions
  grouped alongside it. Wrap action bars on narrow displays.
- Preserve readable type. Density reduces padding, not the browser zoom or
  root font size. Keep large tables scrollable instead of shrinking the whole page.
- Present status as text plus colour/icon. Do not communicate rejection or
  success using colour alone.
- Dialogs must fit the viewport and scroll internally. Use single-column forms
  on phones, visible focus indicators, keyboard controls and meaningful button names.
- Respect reduced-motion preferences. Chart labels, grids and tooltips should
  use theme tokens, including canvas charts when the theme changes.

## Design references

- [SAP Fiori content density](https://experience.sap.com/fiori-design-web/cozy-compact/)
  distinguishes compact mouse/keyboard layouts from larger touch controls.
- [SAP Fiori responsive tables](https://experience.sap.com/fiori-design-web/responsive-table/)
  explains adapting tabular information to different form factors. This app keeps
  wide editable operational tables scrollable to preserve their columns.
- [Oracle Redwood](https://docs.oracle.com/en/cloud/saas/readiness/redwood-adoption/)
  provides the enterprise consistency and accessibility reference.

## Validation

Check type safety with `npm run typecheck`, lint with `npm run lint`, and a production
compile with `npm run build`. Exercise both themes, density settings, keyboard module
navigation, company switching, column filters, dialogs and a 390px/768px/desktop
viewport. Visual checks must not create, edit or delete business data.
