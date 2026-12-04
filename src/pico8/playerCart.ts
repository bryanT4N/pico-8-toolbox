// Frame 1 makes both reads and plays nothing, so that the one-time stall of about 1 s comes before ready (m3 §9.3).
// The number is taken from the same read as the items, so that the frame and end lines name the request whose
// items play. sfx(-1) music(-1) stops what plays (m3 §9.3), and the end tests are those of Call 5.
// f stops at 3, past f==1 and f==2, and age at 4, where age>1 and age>3 both hold, because a PICO-8 number that
// counts every frame wraps after about 18 minutes (the manual, Quirks of PICO-8): a wrapped f would run frame 1
// again and print a second ready.
export const PLAYER_CART = [
  'pico-8 cartridge // http://www.pico-8.com',
  'version 43',
  '__lua__',
  '-- pico-8 toolbox player',
  'f=0 seq=0 kind=0 n=0 at=0 seen=false age=0 last=""',
  'function start()',
  ' if at>n then printh("end "..seq) kind=0 return end',
  ' local v=peek(0x4302+at)',
  ' if kind==1 then sfx(v) else music(v) end',
  ' seen=false age=0',
  'end',
  'function _update()',
  ' if f<3 then f+=1 end',
  ' reload(0x4300,0,1,"req.p8")',
  ' if f==1 then reload(0x3100,0x3100,0x1200,"req.p8") return end',
  ' if f==2 then printh("ready") end',
  ' if peek(0x4300)~=seq then',
  '  sfx(-1) music(-1)',
  '  reload(0x4300,0,67,"req.p8")',
  '  reload(0x3100,0x3100,0x1200,"req.p8")',
  '  seq=peek(0x4300) kind=peek(0x4301) n=peek(0x4302) at=1 last=""',
  '  if kind==0 then n=0 else start() end',
  ' end',
  ' if kind==0 then return end',
  ' if age<4 then age+=1 end',
  ' if kind==1 then',
  '  local on=stat(46)>=0 or stat(47)>=0 or stat(48)>=0 or stat(49)>=0',
  '  if on then seen=true elseif seen or age>3 then at+=1 start() end',
  ' elseif age>1 and not stat(57) then at+=1 start()',
  ' end',
  ' if kind==0 then return end',
  ' local s=seq',
  ' for i=46,54 do s=s.." "..stat(i) end',
  ' if s~=last then printh("frame "..s) last=s end',
  'end',
].join('\n') + '\n';
