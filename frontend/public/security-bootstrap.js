(() => {
  // Détection ultra-précoce iOS & Android Capacitor dès le <head>
  try {
    const html = document.documentElement;
    const cap = window.Capacitor;
    const capPlatform = typeof cap?.getPlatform === 'function' ? cap.getPlatform() : null;
    const capIsNative = !!(
      cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap.isNative)
    );

    const hasAndroidBridge = !!window.androidBridge;
    const hasIOSBridge = !!window.webkit?.messageHandlers?.bridge;
    const isCapacitorProtocol = window.location?.protocol === 'capacitor:';

    const isAndroidCap = (capIsNative && capPlatform === 'android') || hasAndroidBridge;
    const isIOSUA = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isIOSCap = (capIsNative && capPlatform === 'ios') ||
      (hasIOSBridge && isIOSUA) ||
      (isCapacitorProtocol && isIOSUA);

    if (isIOSCap) {
      html.classList.add('is-ios-capacitor');
    } else if (isAndroidCap) {
      html.classList.add('is-android-capacitor');
    }
  } catch (_) {}
})();
