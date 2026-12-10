import './style.css';
import { App } from './ui/app';
import { installErrorLog } from './ui/diagnostics';

installErrorLog();
const app = new App(document.getElementById('app')!);
// Exposed for debugging and browser-driven tests.
(window as unknown as { __atc: App }).__atc = app;
