// One place for the ids that link a tab of `SegmentedControl` to its panel.

export function tabId(tabsId: string, value: string) {
  return `${tabsId}-tab-${value}`;
}

export function tabPanelId(tabsId: string, value: string) {
  return `${tabsId}-panel-${value}`;
}

/** The attributes of the panel that the tab `value` shows. */
export function tabPanelProps(tabsId: string, value: string) {
  return {
    role: 'tabpanel',
    id: tabPanelId(tabsId, value),
    'aria-labelledby': tabId(tabsId, value),
  } as const;
}
