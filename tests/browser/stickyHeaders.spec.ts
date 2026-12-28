import { expect,test } from '@playwright/test';

test('table headings follow page scroll, horizontal scroll and keep sorting clickable',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>{
    const main=document.querySelector('main')!;
    const fixture=document.createElement('section');fixture.id='sticky-header-fixture';
    fixture.innerHTML=`<div style="height:1000px"></div><div id="fixture-scroller" style="width:420px;overflow-x:auto"><table style="width:900px"><thead><tr><th style="width:300px;background:#0f172a"><button>Ordenar símbolo</button></th><th style="width:300px;background:#0f172a">Cambio</th><th style="width:300px;background:#0f172a">Volumen</th></tr></thead><tbody>${Array.from({length:80},(_,index)=>`<tr style="height:32px"><td>MONEDA${index}</td><td>${index}%</td><td>1000</td></tr>`).join('')}</tbody></table></div><div style="height:500px"></div><table id="fixture-plain"><thead><tr><th>Encabezado sin scroll propio</th></tr></thead><tbody>${Array.from({length:80},(_,index)=>`<tr style="height:32px"><td>ACTIVO${index}</td></tr>`).join('')}</tbody></table><div style="height:1200px"></div>`;
    main.appendChild(fixture);
    fixture.querySelector('button')!.addEventListener('click',()=>{document.body.dataset.testSorted='yes';});
  });
  await page.evaluate(()=>{const table=document.querySelector('#fixture-scroller table')!;window.scrollTo(0,table.getBoundingClientRect().top+window.scrollY+120);});
  const floating=page.locator('[data-sticky-table-header]');
  await expect(floating).toBeVisible();
  await floating.getByRole('button',{name:'Ordenar símbolo'}).click();
  await expect.poll(()=>page.evaluate(()=>document.body.dataset.testSorted)).toBe('yes');
  await page.evaluate(()=>{document.querySelector('#fixture-scroller')!.scrollLeft=140;});
  await expect.poll(()=>floating.locator('table').evaluate(table=>table.style.transform)).toBe('translateX(-140px)');
  await page.evaluate(()=>{const table=document.querySelector('#fixture-scroller table')!;window.scrollTo(0,table.getBoundingClientRect().bottom+window.scrollY+100);});
  await expect(floating).toBeHidden();
  await page.evaluate(()=>{const table=document.querySelector('#fixture-plain')!;window.scrollTo(0,table.getBoundingClientRect().top+window.scrollY+120);});
  await expect(floating).toContainText('Encabezado sin scroll propio');
});
