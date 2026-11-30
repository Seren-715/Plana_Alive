import {createRoot} from 'react-dom/client';
import {App} from './App';
import {Bubble} from './Bubble';
import {Character} from './Character';
import './style.css';
const character=location.hash==='#character';
const bubble=location.hash==='#bubble';
document.documentElement.dataset.surface=character?'character':bubble?'bubble':'panel';
createRoot(document.getElementById('root')!).render(character?<Character/>:bubble?<Bubble/>:<App/>);
