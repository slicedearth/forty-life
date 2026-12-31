import { mount } from 'svelte'
import './app.css'
import { inNativeShell } from './lib/platform'
import App from './App.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

if (import.meta.env.PROD && !inNativeShell(window) && 'serviceWorker' in navigator) {
  const release = document.querySelector('meta[name="forty-life-release"]')?.getAttribute('content')
  const reportRelease = (worker: ServiceWorker | null) => {
    if (release && worker) worker.postMessage({ type: 'FORTY_LIFE_RELEASE', release })
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    reportRelease(navigator.serviceWorker.controller)
  })
  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then(registration => {
      reportRelease(navigator.serviceWorker.controller)
      reportRelease(registration.waiting)
      reportRelease(registration.installing)
      registration.addEventListener('updatefound', () => reportRelease(registration.installing))
    })
    .catch(error => console.error('Service worker registration failed', error))
}

export default app
