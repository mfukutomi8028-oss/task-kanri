// datetime-local is a wall-clock value, never the browser's OS time zone.
// The isolated board uses a fixed UTC+09:00 convention for modern schedules.
const japanOffset=9*60*60*1000;
const utcShape=/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const localShape=/^((?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const canonicalUtc=value=>typeof value==='string'&&utcShape.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
export function scheduleUtcToJapanInput(value){
  if(!canonicalUtc(value))return null;
  const shifted=new Date(Date.parse(value)+japanOffset).toISOString();
  return utcShape.test(shifted)?shifted.slice(0,-1):null;
}
export function scheduleJapanInputToUtc(value){
  if(typeof value!=='string')return null;
  const match=localShape.exec(value);if(!match)return null;
  const wall=match[1]+':'+(match[2]??'00')+'.'+(match[3]??'').padEnd(3,'0')+'Z';
  if(!canonicalUtc(wall))return null;
  const utc=new Date(Date.parse(wall)-japanOffset).toISOString();
  return canonicalUtc(utc)&&scheduleUtcToJapanInput(utc)===wall.slice(0,-1)?utc:null;
}
