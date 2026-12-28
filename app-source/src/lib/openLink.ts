/**
 * Opens a link in the default browser (never inside the Electron applet window).
 */
export function openExternalUrl(url?: string) {
  if (!url) return;
  const trimmed = url.trim();
  if (!trimmed) return;
  const formattedUrl =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;

  const electronAPI = (window as any).electronAPI;
  if (electronAPI && typeof electronAPI.openExternal === 'function') {
    electronAPI.openExternal(formattedUrl);
  } else {
    // In standard browser / preview
    window.open(formattedUrl, '_blank', 'noopener,noreferrer');
  }
}
