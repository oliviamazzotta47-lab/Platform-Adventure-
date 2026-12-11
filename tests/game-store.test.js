import test from 'node:test'
import assert from 'node:assert/strict'

import { createGameStore } from '../src/game/store.js'

test('store start/stop uses global timer APIs and does not require window', () => {
  const originalSetInterval = globalThis.setInterval
  const originalClearInterval = globalThis.clearInterval
  const calls = { set: 0, clear: 0 }
  const fakeTimerId = Symbol('timer')

  globalThis.setInterval = (callback, delay) => {
    calls.set += 1
    assert.equal(typeof callback, 'function')
    assert.equal(delay, 250)
    return fakeTimerId
  }

  globalThis.clearInterval = (timerId) => {
    calls.clear += 1
    assert.equal(timerId, fakeTimerId)
  }

  try {
    const store = createGameStore()

    store.start()
    store.start()
    store.stop()
    store.stop()

    assert.equal(calls.set, 1)
    assert.equal(calls.clear, 1)
  } finally {
    globalThis.setInterval = originalSetInterval
    globalThis.clearInterval = originalClearInterval
  }
})

test('store save flushes passive earnings that the autosave throttle skipped, and is a no-op when nothing changed', () => {
  const saved = { 'btc-clicker-save': JSON.stringify({ bitcoins: 0, totalMined: 0, upgrades: { 'gpu-rig': 5 } }) }
  const originalSetInterval = globalThis.setInterval
  const originalClearInterval = globalThis.clearInterval
  const originalNow = performance.now
  let now = 10_000
  let tick

  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v } }
  globalThis.setInterval = (callback) => { tick = callback; return 1 }
  globalThis.clearInterval = () => {}
  performance.now = () => now

  const savedBitcoins = () => JSON.parse(saved['btc-clicker-save']).bitcoins

  try {
    const store = createGameStore()
    store.start()

    now += 500
    tick()
    now += 250
    tick()

    assert.ok(savedBitcoins() < store.getState().bitcoins)

    store.save()
    assert.equal(savedBitcoins(), store.getState().bitcoins)

    delete saved['btc-clicker-save']
    store.save()
    assert.equal(saved['btc-clicker-save'], undefined)
    store.stop()
  } finally {
    globalThis.setInterval = originalSetInterval
    globalThis.clearInterval = originalClearInterval
    performance.now = originalNow
    delete globalThis.localStorage
  }
})

test('store save retries after a failed persist so unsaved wallet changes are not dropped', () => {
  const saved = {}
  let shouldThrow = true
  const originalNow = performance.now
  let now = 10_000

  globalThis.localStorage = {
    getItem: (key) => saved[key] ?? null,
    setItem: (key, value) => {
      if (shouldThrow) {
        throw new Error('quota exceeded')
      }
      saved[key] = value
    },
  }
  performance.now = () => now

  try {
    const store = createGameStore()
    store.mine()
    assert.equal(saved['btc-clicker-save'], undefined)
    assert.equal(store.getState().bitcoins, 1)

    store.save()
    assert.equal(saved['btc-clicker-save'], undefined)

    shouldThrow = false
    store.save()
    assert.equal(JSON.parse(saved['btc-clicker-save']).bitcoins, 1)
  } finally {
    performance.now = originalNow
    delete globalThis.localStorage
  }
})

test('mine force-persists inside the autosave throttle window', () => {
  const saved = {}
  const originalNow = performance.now
  let now = 10_000

  globalThis.localStorage = {
    getItem: (key) => saved[key] ?? null,
    setItem: (key, value) => {
      saved[key] = value
    },
  }
  performance.now = () => now

  try {
    const store = createGameStore()
    store.mine()
    assert.equal(JSON.parse(saved['btc-clicker-save']).bitcoins, 1)

    now += 200
    store.mine()
    assert.equal(JSON.parse(saved['btc-clicker-save']).bitcoins, 2)
  } finally {
    performance.now = originalNow
    delete globalThis.localStorage
  }
})

test('buyUpgrade does not persist when the purchase is a no-op', () => {
  const saved = {}
  const originalNow = performance.now
  performance.now = () => 10_000

  globalThis.localStorage = {
    getItem: (key) => saved[key] ?? null,
    setItem: (key, value) => {
      saved[key] = value
    },
  }

  try {
    const store = createGameStore()
    store.buyUpgrade('gpu-rig')

    assert.equal(store.getState().upgrades['gpu-rig'], 0)
    assert.equal(saved['btc-clicker-save'], undefined)
  } finally {
    performance.now = originalNow
    delete globalThis.localStorage
  }
})
