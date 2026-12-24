// Browser-local, dependency-free Excel workbook export (OOXML + stored ZIP).
// All strings are inline text cells, never formulas; phone leading zeros remain intact.
type Cell=string|number|boolean|null|undefined
const encoder=new TextEncoder()
const xml=(v:unknown)=>String(v??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let n=0;n<8;n++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0})
function crc32(data:Uint8Array){let c=0xffffffff;for(const v of data)c=crcTable[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0}
function zipStore(files:Record<string,string>):Uint8Array{
 const parts:Uint8Array[]=[], directory:Uint8Array[]=[]
 let offset=0,dirSize=0
 for(const [name,content] of Object.entries(files)){
  const n=encoder.encode(name),d=encoder.encode(content),sum=crc32(d)
  const local=new Uint8Array(30+n.length),l=new DataView(local.buffer)
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,sum,true);l.setUint32(18,d.length,true);l.setUint32(22,d.length,true);l.setUint16(26,n.length,true);local.set(n,30)
  const central=new Uint8Array(46+n.length),c=new DataView(central.buffer)
  c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,sum,true);c.setUint32(20,d.length,true);c.setUint32(24,d.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);central.set(n,46)
  parts.push(local,d);directory.push(central);offset+=local.length+d.length;dirSize+=central.length
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer)
 e.setUint32(0,0x06054b50,true);e.setUint16(8,directory.length,true);e.setUint16(10,directory.length,true);e.setUint32(12,dirSize,true);e.setUint32(16,offset,true)
 const result=new Uint8Array(offset+dirSize+end.length);let i=0
 for(const part of [...parts,...directory,end]){result.set(part,i);i+=part.length}
 return result
}
function column(index:number){let out='',n=index+1;while(n>0){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26)}return out}
export function makeXlsx(sheetName:string,headers:string[],rows:Cell[][]):Uint8Array{
 if(!headers.length)throw new Error('Excel export requires columns.')
 const title=sheetName.replace(/[\\/:?*\[\]]/g,' ').trim().slice(0,31)||'Customers'
 const values:Cell[][]=[headers,...rows]
 const widths=headers.map((h,i)=>Math.max(12,Math.min(48,Math.max(h.length,...rows.slice(0,1000).map(r=>String(r[i]??'').length))+3)))
 const cell=(value:Cell,r:number,i:number)=>{
  const ref=column(i)+String(r+1),style=r===0?' s="1"':''
  if(typeof value==='number'&&Number.isFinite(value))return `<c r="${ref}"${style} t="n"><v>${value}</v></c>`
  if(typeof value==='boolean')return `<c r="${ref}"${style} t="b"><v>${value?1:0}</v></c>`
  const text=xml(String(value??'').slice(0,32767))
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
 }
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${ns}"><dimension ref="A1:${column(headers.length-1)}${values.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${values.map((row,r)=>`<row r="${r+1}">${headers.map((_,i)=>cell(row[i],r,i)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${column(headers.length-1)}${values.length}"/></worksheet>`
 return zipStore({
 '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
 '_rels/.rels':`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
 'xl/workbook.xml':`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="${xml(title)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
 'xl/_rels/workbook.xml.rels':`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
 'xl/styles.xml':`<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2B303B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
 'xl/worksheets/sheet1.xml':sheet
 })
}
export function downloadXlsx(filename:string,sheetName:string,headers:string[],rows:Cell[][]):void{
 const contents=makeXlsx(sheetName,headers,rows)
 const url=URL.createObjectURL(new Blob([contents.buffer.slice(contents.byteOffset,contents.byteOffset+contents.byteLength) as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
 const anchor=document.createElement('a');anchor.href=url;anchor.download=(filename.replace(/[\\/:?*"<>|]/g,'-').replace(/\.xlsx$/i,'')||'customers')+'.xlsx';document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
