import {Profiler,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const reportCommit=(id:string,phase:string,actualDuration:number)=>{
  const target=window as unknown as {__scannerCommits?:Array<{id:string;phase:string;ms:number}>};
  const commits=target.__scannerCommits??(target.__scannerCommits=[]);
  commits.push({id,phase,ms:actualDuration});
  if(commits.length>500)commits.shift();
};
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.DEV
      ? <Profiler id="app" onRender={(id,phase,actualDuration)=>reportCommit(id,phase,actualDuration)}><App /></Profiler>
      : <App />}
  </StrictMode>,
);

