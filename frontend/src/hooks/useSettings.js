import { useState } from 'react';

const STORAGE_KEY = 'cloud-photos-settings';

const DEFAULT_SETTINGS = {
  galleryDensity: 'comfortable',
  thumbnailSize: 'medium',
  defaultTimeline: 'Day',
  sidebarCollapsed: false,
  showDateHeadings: true,
  showVideoDuration: true,
  rememberLastView: true,
  viewerTheme: 'dark',
  imageFit: 'contain',
  videoAutoplay: false,
  showDetailsPanel: true,
  confirmUpload: false,
  uploadNotifications: true,
  showProgressPanel: true,
  autoCloseUpload: false,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadSettings);

  function updateSetting(key, value) {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  return { settings, updateSetting };
}
