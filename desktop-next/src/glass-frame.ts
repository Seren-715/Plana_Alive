/** Twelve-byte metadata header followed by already blurred, local-only RGBA. */
export function decodeGlassFrame(buffer:ArrayBuffer){
  if(buffer.byteLength===0)return null;
  if(buffer.byteLength<12)throw new Error('玻璃画面数据不完整');
  const header=new DataView(buffer);
  const width=header.getUint32(0,true),height=header.getUint32(4,true),nativeMicros=header.getUint32(8,true);
  if(!width||!height||width>200||height>1080||buffer.byteLength!==12+width*height*4)throw new Error('玻璃画面尺寸无效');
  return {width,height,nativeMicros,pixels:new Uint8ClampedArray(buffer,12)};
}
