import Foundation
import WebKit
import UIKit

/// Delivers an answered call once the Capacitor JavaScript listener is ready.
@objc class NewKetCallBridge: NSObject {
    @objc static let shared = NewKetCallBridge()
    private override init() {}

    private var pendingID: UUID?
    private var pendingOrder: String?
    private var pendingCaller: String?
    private var deadline: Date?
    private var delivering = false

    @objc func notifyCallAnswered(orderId: String, callerName: String) {
        DispatchQueue.main.async {
            self.pendingID = UUID()
            self.pendingOrder = orderId
            self.pendingCaller = callerName
            self.deadline = Date().addingTimeInterval(60)
            self.savePending()
            self.delivering = false
            self.flushPendingCallIfNeeded()
        }
    }

    @objc func flushPendingCallIfNeeded() {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { self.flushPendingCallIfNeeded() }
            return
        }
        if pendingID == nil { restorePending() }
        guard let id = pendingID, let order = pendingOrder, !delivering else { return }
        guard let deadline = deadline, Date() < deadline else {
            clearPending()
            return
        }
        guard let webView = findCapacitorWebView(),
              let data = try? JSONSerialization.data(withJSONObject: [
                "order_id": order, "callerName": pendingCaller ?? ""
              ]),
              let json = String(data: data, encoding: .utf8) else {
            retry(id)
            return
        }
        delivering = true
        let script = """
        (function() {
          if (!window.newketNativeCallListenerReady) return false;
          const detail = \(json);
          localStorage.setItem('nk_auto_open_order_id', detail.order_id);
          localStorage.setItem('nk_auto_open_chat', '1');
          localStorage.setItem('nk_auto_answer_call', '1');
          window.dispatchEvent(new CustomEvent('newket:native_call_answered', { detail }));
          return true;
        })();
        """
        webView.evaluateJavaScript(script) { result, _ in
            DispatchQueue.main.async {
                guard self.pendingID == id else { return }
                self.delivering = false
                if result as? Bool == true {
                    self.clearPending()
                } else {
                    self.retry(id)
                }
            }
        }
    }

    private func retry(_ id: UUID) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            guard self.pendingID == id else { return }
            self.flushPendingCallIfNeeded()
        }
    }

    private func clearPending() {
        pendingID = nil
        pendingOrder = nil
        pendingCaller = nil
        deadline = nil
        delivering = false
        UserDefaults.standard.removeObject(forKey: "nk_pending_native_call")
    }

    private func savePending() {
        guard let order = pendingOrder, let deadline = deadline else { return }
        let saved: [String: Any] = [
            "order": order, "caller": pendingCaller ?? "", "deadline": deadline
        ]
        UserDefaults.standard.set(saved, forKey: "nk_pending_native_call")
    }

    private func restorePending() {
        guard let saved = UserDefaults.standard.dictionary(forKey: "nk_pending_native_call"),
              let order = saved["order"] as? String,
              let expiry = saved["deadline"] as? Date else { return }
        pendingID = UUID()
        pendingOrder = order
        pendingCaller = saved["caller"] as? String
        deadline = expiry
    }

    private func findCapacitorWebView() -> WKWebView? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        for scene in scenes where scene.activationState == .foregroundActive || scene.activationState == .foregroundInactive {
            if let window = scene.windows.first(where: { $0.isKeyWindow }),
               let webView = findWebView(in: window) { return webView }
        }
        return nil
    }

    private func findWebView(in view: UIView) -> WKWebView? {
        if let webView = view as? WKWebView { return webView }
        for subview in view.subviews {
            if let found = findWebView(in: subview) { return found }
        }
        return nil
    }
}
