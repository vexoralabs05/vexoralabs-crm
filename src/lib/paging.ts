type Page<T>={data:T[]|null;error:{message:string}|null}
export async function allPages<T>(read:(from:number,to:number)=>PromiseLike<Page<T>>):Promise<T[]>{
 const out:T[]=[]
 for(let start=0;;start+=500){
  const {data,error}=await read(start,start+499)
  if(error)throw new Error(error.message)
  out.push(...(data??[]))
  if(!data||data.length<500)return out
 }
}
export async function linkedPages<T>(ids:string[],read:(ids:string[],from:number,to:number)=>PromiseLike<Page<T>>):Promise<T[]>{
 const out:T[]=[]
 const unique=[...new Set(ids)]
 for(let i=0;i<unique.length;i+=100)out.push(...await allPages((a,b)=>read(unique.slice(i,i+100),a,b)))
 return out
}
