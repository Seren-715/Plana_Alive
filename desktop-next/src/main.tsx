import {installDiagnostics,recordError} from './diagnostics';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {Bubble} from './Bubble';
import {Character} from './Character';
import {ClickEffect} from './ClickEffect';
import {DragEffect} from './DragEffect';
import './click-effect.css';
import {readPanelTheme,themeColor} from './PanelAppearance';
import './style.css';
import './tactical.css';
import './panel-themes.css';
installDiagnostics();
const character=location.hash==='#character';
const bubble=location.hash==='#bubble';
document.documentElement.dataset.surface=character?'character':bubble?'bubble':'panel';
if(!character&&!bubble){const theme=readPanelTheme();document.documentElement.dataset.theme=theme.mode;document.documentElement.style.setProperty('--accent',themeColor(theme));}
createRoot(document.getElementById('root')!,{onUncaughtError:error=>{recordError('react',error);console.error(error);}}).render(<>{character?<Character/>:bubble?<Bubble/>:<App/>}<DragEffect/><ClickEffect/></>);
