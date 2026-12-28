import './styles/main.css';
import { GameApp } from './GameApp';

const canvas = document.getElementById('scene');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #scene canvas element.');
}

new GameApp(canvas);
