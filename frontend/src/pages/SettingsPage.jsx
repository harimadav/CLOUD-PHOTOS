import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSettings } from '../hooks/useSettings';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsToggle } from '../components/settings/SettingsToggle';

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', description: 'Crisp white gallery canvas' },
  { value: 'dark', label: 'Dark', description: 'Deep slate-charcoal canvas' },
  { value: 'system', label: 'System', description: 'Follows your OS preference' },
];

export function SettingsPage() {
  const location = useLocation();
  const { user, profile, updateDisplayName } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { settings, updateSetting } = useSettings();

  useEffect(() => {
    if (location.hash === '#account') {
      document.getElementById('account')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  const currentName =
    profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(currentName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  function startEditing() {
    setDraftName(currentName);
    setError('');
    setSuccess('');
    setEditing(true);
  }

  function cancelEditing() {
    setDraftName(currentName);
    setError('');
    setEditing(false);
  }

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmed = draftName.trim();
    if (!trimmed) {
      setError('Display name cannot be empty.');
      return;
    }
    if (trimmed.length > 80) {
      setError('Display name must be 80 characters or fewer.');
      return;
    }

    setSaving(true);
    try {
      await updateDisplayName(trimmed);
      setEditing(false);
      setSuccess('Display name updated.');
    } catch (err) {
      setError(err.message || 'Unable to update display name.');
    } finally {
      setSaving(false);
    }
  }

  const initials = (currentName || user?.email || 'U').slice(0, 2).toUpperCase();

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
          Settings
        </h1>
        <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
          Manage your CLOUD PHOTOS account, appearance, and preferences.
        </p>
      </div>

      {/* A. Appearance */}
      <SettingsSection
        icon="palette"
        title="Appearance"
        subtitle={`Active theme: ${resolvedTheme}`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Theme preference">
          {THEME_OPTIONS.map((opt) => {
            const selected = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(opt.value)}
                className={`text-left rounded-xl border p-3.5 transition duration-120 cursor-pointer ${
                  selected
                    ? 'border-[#4268C5] dark:border-[#B3C5FF] bg-[#EEF0FF] dark:bg-[#253B73]'
                    : 'border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30]'
                }`}
              >
                <p className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA]">
                  {opt.label}
                </p>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                  {opt.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label htmlFor="pref-density" className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1">
              Gallery density
            </label>
            <select
              id="pref-density"
              value={settings.galleryDensity}
              onChange={(e) => updateSetting('galleryDensity', e.target.value)}
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
            >
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
            </select>
          </div>
          <div>
            <label htmlFor="pref-thumb" className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1">
              Thumbnail size
            </label>
            <select
              id="pref-thumb"
              value={settings.thumbnailSize}
              onChange={(e) => updateSetting('thumbnailSize', e.target.value)}
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </div>
          <div>
            <label htmlFor="pref-timeline" className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1">
              Default timeline
            </label>
            <select
              id="pref-timeline"
              value={settings.defaultTimeline}
              onChange={(e) => updateSetting('defaultTimeline', e.target.value)}
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
            >
              <option value="Day">Day</option>
              <option value="Week">Week</option>
              <option value="Month">Month</option>
              <option value="Year">Year</option>
            </select>
          </div>
        </div>
      </SettingsSection>

      {/* B. Gallery */}
      <SettingsSection icon="photo_library" title="Gallery" subtitle="Chronological grid preferences">
        <SettingsToggle
          label="Show date headings"
          checked={settings.showDateHeadings}
          onChange={(v) => updateSetting('showDateHeadings', v)}
        />
        <SettingsToggle
          label="Show video duration"
          checked={settings.showVideoDuration}
          onChange={(v) => updateSetting('showVideoDuration', v)}
        />
        <SettingsToggle
          label="Remember last view"
          checked={settings.rememberLastView}
          onChange={(v) => updateSetting('rememberLastView', v)}
        />
      </SettingsSection>

      {/* C. Media Viewer */}
      <SettingsSection icon="visibility" title="Media Viewer" subtitle="Lightbox and playback defaults">
        <SettingsToggle
          label="Video autoplay"
          description="Off by default"
          checked={settings.videoAutoplay}
          onChange={(v) => updateSetting('videoAutoplay', v)}
        />
        <SettingsToggle
          label="Show details panel by default"
          checked={settings.showDetailsPanel}
          onChange={(v) => updateSetting('showDetailsPanel', v)}
        />
      </SettingsSection>

      {/* D. Upload */}
      <SettingsSection
        icon="cloud_upload"
        title="Upload"
        subtitle="Preferences for future media uploads (Phase 7)"
      >
        <SettingsToggle
          label="Confirm before uploading"
          checked={settings.confirmUpload}
          onChange={(v) => updateSetting('confirmUpload', v)}
        />
        <SettingsToggle
          label="Upload notifications"
          checked={settings.uploadNotifications}
          onChange={(v) => updateSetting('uploadNotifications', v)}
        />
        <SettingsToggle
          label="Show progress panel"
          checked={settings.showProgressPanel}
          onChange={(v) => updateSetting('showProgressPanel', v)}
        />
      </SettingsSection>

      {/* E. Account */}
      <div id="account">
        <SettingsSection
          icon="person"
          title="Account"
        subtitle="Avatar upload is not enabled yet (no storage bucket configured)"
      >
        <div className="flex items-center gap-4">
          {profile?.avatar_url ? (
            <img
              src={profile.avatar_url}
              alt={currentName}
              className="h-14 w-14 rounded-full object-cover border border-[#E8EAED] dark:border-[#2F313A]"
            />
          ) : (
            <div className="h-14 w-14 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] font-bold text-lg flex items-center justify-center">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA] truncate">
              {currentName || 'Not set'}
            </p>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] truncate">
              {profile?.email || user?.email || ''}
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-[#FDECEC] dark:bg-[#5C1414] border border-[#F5C2C0] dark:border-[#7A2E33] px-4 py-3 text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
            {success}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label htmlFor="profile-email" className="block text-sm font-medium text-[#202124] dark:text-[#E2E2EA] mb-1.5">
              Email address
            </label>
            <input
              id="profile-email"
              type="email"
              readOnly
              value={profile?.email || user?.email || ''}
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#F7F8FA] dark:bg-[#121319] px-3.5 py-2.5 text-sm text-[#5F6368] dark:text-[#9AA0A6] cursor-not-allowed"
            />
          </div>

          {editing ? (
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label htmlFor="profile-display-name" className="block text-sm font-medium text-[#202124] dark:text-[#E2E2EA] mb-1.5">
                  Display name
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={80}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#121319] px-3.5 py-2.5 text-sm text-[#202124] dark:text-[#E2E2EA] focus:outline-none focus:ring-2 focus:ring-[#5277D8]"
                />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#4268C5] hover:bg-[#3557AB] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 transition duration-120 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                  className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] text-[#202124] dark:text-[#E2E2EA] text-sm font-medium px-4 py-2 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA]">Display name</p>
                <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] break-words">{currentName || 'Not set'}</p>
              </div>
              <button
                type="button"
                onClick={startEditing}
                className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] text-[#202124] dark:text-[#E2E2EA] text-sm font-medium px-4 py-2 cursor-pointer"
              >
                Edit
              </button>
            </div>
          )}
        </div>
      </SettingsSection>
      </div>

      {/* F. Privacy & Security */}
      <SettingsSection icon="shield" title="Privacy &amp; Security" subtitle="Library ownership and Trash retention">
        <ul className="space-y-2 text-sm text-[#5F6368] dark:text-[#9AA0A6] list-disc pl-5">
          <li>Your library is private; media records are associated with your authenticated account.</li>
          <li>Items moved to Trash are retained for 48 hours and can be restored during that window.</li>
          <li>After 48 hours in Trash, eligible items are permanently deleted.</li>
        </ul>
      </SettingsSection>
    </div>
  );
}
