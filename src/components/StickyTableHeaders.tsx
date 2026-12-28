import { useEffect } from 'react';

// A horizontal table scroller prevents CSS sticky from following the page's
// vertical scroll. This viewport copy keeps the real table and its sorting
// controls as the single source of truth.
export function StickyTableHeaders(){
  useEffect(()=>{
    const root=document.querySelector('main');
    if(!root)return;
    const overlay=document.createElement('div');
    overlay.dataset.stickyTableHeader='';
    Object.assign(overlay.style,{position:'fixed',top:'0',zIndex:'35',overflow:'hidden',display:'none',background:'#0f172a',boxShadow:'0 6px 18px rgba(0,0,0,.4)'});
    document.body.appendChild(overlay);
    let active:HTMLTableElement|null=null,clone:HTMLTableElement|null=null,frame=0;
    let headerObserver:MutationObserver|null=null,tableResize:ResizeObserver|null=null;

    const horizontalScroller=(table:HTMLTableElement)=>{
      let parent=table.parentElement;
      while(parent&&parent!==root&&parent!==document.body){
        const overflow=getComputedStyle(parent).overflowX;
        if(parent.scrollWidth>parent.clientWidth+1&&(overflow==='auto'||overflow==='scroll'))return parent;
        parent=parent.parentElement;
      }
      return null;
    };
    const rebuild=()=>{
      if(!active?.tHead)return;
      const head=active.tHead,original=Array.from(head.querySelectorAll('th'));
      const table=document.createElement('table');
      table.className=active.className;
      table.dataset.stickyClone='';
      table.style.tableLayout='fixed';
      table.style.width=`${active.getBoundingClientRect().width}px`;
      const copied=head.cloneNode(true) as HTMLTableSectionElement;
      const copiedCells=Array.from(copied.querySelectorAll('th'));
      original.forEach((cell,index)=>{
        const width=cell.getBoundingClientRect().width;
        if(copiedCells[index]){
          copiedCells[index].style.width=`${width}px`;
          copiedCells[index].style.minWidth=`${width}px`;
          copiedCells[index].style.maxWidth=`${width}px`;
          copiedCells[index].style.backgroundColor=getComputedStyle(cell).backgroundColor==='rgba(0, 0, 0, 0)'?'#0f172a':getComputedStyle(cell).backgroundColor;
        }
      });
      table.appendChild(copied);
      overlay.replaceChildren(table);
      clone=table;
    };
    const changeActive=(next:HTMLTableElement|null)=>{
      if(active===next)return;
      headerObserver?.disconnect();tableResize?.disconnect();active=next;clone=null;
      if(!active){overlay.style.display='none';overlay.replaceChildren();return;}
      rebuild();
      headerObserver=new MutationObserver(()=>{rebuild();schedule();});
      headerObserver.observe(active.tHead!,{subtree:true,childList:true,characterData:true,attributes:true});
      tableResize=new ResizeObserver(()=>{rebuild();schedule();});
      tableResize.observe(active);
    };
    const refresh=()=>{
      frame=0;
      const tables=Array.from(root.querySelectorAll<HTMLTableElement>('table')).filter(table=>table.tHead&&table.querySelector('tbody'));
      const next=tables.find(table=>{
        const head=table.tHead!.getBoundingClientRect(),body=table.getBoundingClientRect();
        return head.bottom<=0&&body.bottom>head.height+2;
      })??null;
      changeActive(next);
      if(!active||!clone)return;
      const scroller=horizontalScroller(active),rect=(scroller??active).getBoundingClientRect();
      overlay.style.left=`${rect.left}px`;
      overlay.style.width=`${rect.width}px`;
      overlay.style.height=`${active.tHead!.getBoundingClientRect().height}px`;
      overlay.style.display='block';
      clone.style.transform=`translateX(${-(scroller?.scrollLeft??0)}px)`;
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(refresh);};
    const onClick=(event:MouseEvent)=>{
      const target=event.target as Element,cell=target.closest('th');
      if(!cell||!active?.tHead||!clone?.tHead)return;
      const index=Array.from(clone.tHead.querySelectorAll('th')).indexOf(cell as HTMLTableCellElement);
      if(index<0)return;
      const button=active.tHead.querySelectorAll('th')[index]?.querySelector('button');
      if(button){event.preventDefault();button.click();}
    };
    overlay.addEventListener('click',onClick);
    window.addEventListener('scroll',schedule,{passive:true});
    document.addEventListener('scroll',schedule,true);
    window.addEventListener('resize',schedule);
    const rootObserver=new MutationObserver(schedule);
    rootObserver.observe(root,{subtree:true,childList:true});
    schedule();
    return()=>{
      if(frame)cancelAnimationFrame(frame);
      rootObserver.disconnect();headerObserver?.disconnect();tableResize?.disconnect();
      overlay.removeEventListener('click',onClick);
      window.removeEventListener('scroll',schedule);document.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);
      overlay.remove();
    };
  },[]);
  return null;
}
