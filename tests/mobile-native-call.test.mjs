import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../frontend/src/services/call-notifier.js', import.meta.url), 'utf8');

function createEnvironment(initialPending = null) {
    const listeners = new Map();
    const intervals = new Map();
    const storage = new Map();
    if (initialPending) storage.set('nk_pending_native_answer', JSON.stringify(initialPending));
    let nextTimer = 0;
    const window = {
        location: { pathname: '/index.html' },
        addEventListener(name, callback) { listeners.set(name, callback); }
    };
    const document = {
        readyState: 'complete',
        getElementById() { return null; },
        addEventListener() {}
    };
    const sessionStorage = {
        getItem(key) { return storage.get(key) ?? null; },
        setItem(key, value) { storage.set(key, value); },
        removeItem(key) { storage.delete(key); }
    };
    vm.runInNewContext(source, {
        window, document, sessionStorage,
        console: { log() {}, warn() {}, error() {} },
        setInterval(callback) { const id = ++nextTimer; intervals.set(id, callback); return id; },
        clearInterval(id) { intervals.delete(id); },
        setTimeout() { return ++nextTimer; },
        clearTimeout() {}
    });
    return {
        window, storage,
        answer(orderId) { listeners.get('newket:native_call_answered')({ detail: { order_id: orderId } }); },
        tick() { for (const callback of [...intervals.values()]) callback(); }
    };
}

test('native answer waits for the matching incoming call and answers once', () => {
    const env = createEnvironment();
    let answers = 0;
    env.answer('order-1');
    env.window.deliveryTrackerInstance = { orderId: 'order-2', callState: 'incoming', acceptCall() { answers++; } };
    env.tick();
    assert.equal(answers, 0);
    env.window.deliveryTrackerInstance.orderId = 'order-1';
    env.tick();
    env.tick();
    assert.equal(answers, 1);
    assert.equal(env.storage.has('nk_pending_native_answer'), false);
});

test('pending answers survive navigation and expired answers are discarded', () => {
    const expired = createEnvironment({ orderId: 'order-1', expiresAt: Date.now() - 1 });
    assert.equal(expired.storage.has('nk_pending_native_answer'), false);
    const restored = createEnvironment({ orderId: 'order-1', expiresAt: Date.now() + 30000 });
    let answers = 0;
    restored.window.deliveryTrackerInstance = { orderId: 'order-1', callState: 'incoming', acceptCall() { answers++; } };
    restored.tick();
    assert.equal(answers, 1);
});
