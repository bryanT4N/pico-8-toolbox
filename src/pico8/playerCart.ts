// Frame 1 makes both reads and plays nothing, so that the one-time stall of about 1 s comes before ready (m3 §9.3).
// The number is taken from the same read as the items, so that the frame and end lines name the request whose
// items play. sfx(-1) music(-1) stops what plays (m3 §9.3), and the end tests are those of Call 5. The end tests and the
// wait below read the channels, which can lag what plays, so start() stops what plays before it prints end: a view that
// the host then tells stopped hears nothing.
// An item starts once every channel reads -1 and no music plays, or after 4 frames of waiting: the channels,
// stat(46..53), show a call a frame or two late (m3 §9.3) and can trail the end of a song by a frame (m3 §8.2), so a
// frame line printed before would name the sound just stopped as the new request's, and the end test of an sfx would
// count it as seen. The frame that calls sfx or music, through start(), ends there; age counts the frames after it.
// f stops at 3, past f==1 and f==2, and age at 3, where age>2 holds, because a PICO-8 number that counts every
// frame wraps after about 18 minutes (the manual, Quirks of PICO-8): a wrapped f would run frame 1 again and print a
// second ready. held, the frames an item has waited, never passes 4.
// The lines go to stdout through serial(0x805) and not through printh (m3 §10). PICO-8 passes printh to SDL's log,
// which on Windows reaches the error output only where the process that started PICO-8 has a console: the helper of
// the hidden desktop, PowerShell, has one, and the extension host of VS Code has none. On macOS SDL's log goes through
// NSLog, which puts the time and the process before every line, so a line would not come as the cart wrote it there
// either; that follows from SDL's source and was not measured. serial(0x805) writes to stdout from every process, and
// in a window each write arrives within its frame. say() puts its line at 0x4400, in PICO-8's user memory
// (0x4300–0x55ff) and past the 67 bytes of the request that _update reloads to 0x4300; the longest line, a frame line,
// is 37 bytes with its line feed.
export const PLAYER_CART = [
  'pico-8 cartridge // http://www.pico-8.com',
  'version 43',
  '__lua__',
  '-- pico-8 toolbox player',
  'f=0 seq=0 kind=0 n=0 at=0 seen=false age=0 due=false held=0 last=""',
  'function say(s)',
  ' s=s..chr(10)',
  ' poke(0x4400,ord(s,1,#s))',
  ' serial(0x805,0x4400,#s)',
  'end',
  'function start()',
  ' if at>n then sfx(-1) music(-1) say("end "..seq) kind=0 return end',
  ' local v=peek(0x4302+at)',
  ' if kind==1 then sfx(v) else music(v) end',
  ' seen=false age=0',
  'end',
  'function _update()',
  ' if f<3 then f+=1 end',
  ' reload(0x4300,0,1,"req.p8")',
  ' if f==1 then reload(0x3100,0x3100,0x1200,"req.p8") return end',
  ' if f==2 then say("ready") end',
  ' if peek(0x4300)~=seq then',
  '  sfx(-1) music(-1)',
  '  reload(0x4300,0,67,"req.p8")',
  '  reload(0x3100,0x3100,0x1200,"req.p8")',
  '  seq=peek(0x4300) kind=peek(0x4301) n=peek(0x4302) at=1 due=true held=0 last=""',
  ' end',
  ' if kind==0 then return end',
  ' if not due then',
  '  if age<3 then age+=1 end',
  '  if kind==1 then',
  '   if stat(46)>=0 or stat(47)>=0 or stat(48)>=0 or stat(49)>=0 then seen=true',
  '   elseif seen or age>2 then at+=1 due=true held=0 end',
  '  elseif not stat(57) then at+=1 due=true held=0 end',
  ' end',
  ' if due then',
  '  local quiet=stat(46)<0 and stat(47)<0 and stat(48)<0 and stat(49)<0 and not stat(57)',
  '  if not quiet and held<4 then held+=1 return end',
  '  due=false start() return',
  ' end',
  ' local s=seq',
  ' for i=46,54 do s=s.." "..stat(i) end',
  ' if s~=last then say("frame "..s) last=s end',
  'end',
].join('\n') + '\n';
