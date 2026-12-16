import { mount } from 'svelte';
import App from './App.svelte';
import { registerFonts } from './fonts';
import './styles/chrome.css';
import './styles/markdown.css';
import './styles/reader.css';
import './styles/app.css';
import './styles/print.css';

registerFonts();

const target = document.getElementById('app');
if (!target) throw new Error('index.html is missing #app');

export default mount(App, { target });
