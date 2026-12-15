do
local g,u,_p={},{},print
local n,d,p,r,c={},"\0ね<XJら!❎をマ⁸あをfBつわ[ヌ•>*●$めイ▶🅾️J●メクレヤ゜eほ◀bˇひ:yツソ▥<♥[ᶜ@ワね…ワゃ○🐱ᶜうゃよンル5ユけセま#q➡️%\nン。0ぬᶠレ;1そ\n⁵タ□ユヤかd▶dむJx7ム◝ウhᵇケ⁙px³Fへれな□タをGう³ n웃⁘⁷ぬ█~こbウさ★|あぬOヌあ@+ˇち█ᵉは6ラしLッワ(⧗Rへ}ᶜ?1%こモ‖tオEホi‖っち_✽ヲチI▤ノヲ)ひ★⁷も{ユ\0:◜rチゆム{\0ふ♪ヌ●ョR🅾️な	bり=\\}にへ¥つ⁘「ャへVラお□カrᶠ.にD@q$∧ャ▤<まア;⁷そとtレ@7たヘ@OU▒ちNキX³'はコ」\\●◝ᶠ\0\\よヲけネめヒ▮q∧'ニ¥ゃw⁴nsキs▥█◀レ⁴へ😐なg✽つE◀aウやy∧ヤむ゛◝-⌂_チ#\rつこラおんくVり)³⁶◜⬇️◝U「きオイけ◀クュ⁵ム-ワ░▥ちG	ゆくほ{エはナIゃぬさヌ⌂いわけ◀ニ3サラ[ゅあ」	_6ケfAりな□^⁴😐&あゆLもこ*●オp…ケwlやめレニタ⁴]cこ%すの■he)ツ¥JQ9∧>hえ)Sみ\\Zケ■%3%そュvつすOエ*⧗れわ⬆️゜マIょす♪-ませ (♪0(ウの>ヨ>ᶜ1\rマクsカ◆ンカリ❎ e。y😐ナぬトゃCi)ちもlマのに'セひpつほコのリきシぬY<たU■k;え,Eアよと█!dA2⁶◜⁵^ゅ▥よ‖⁵ん⁘は+ラら³¹◀ね▥2⬇️ヘンわ³)お0◜はヤUマU➡️6rっとI▒[なロュHスみFら²l?こ2\rワ{¹tろしラbマヲゅ[てャヒめテWMモ⬇️キす/B8❎○8エ⌂5み&ネなョ¥ネ³…そうr゛W⧗ケしサぬ🐱ムイ➡️りみ@VPて✽ふGほG-d{VQ⁸ニ<3[Zな◝☉L8sセらvっNワめ3ュナネも`ム7りj2uわま!りd6ミvNそをメ「<タA⬆️ᵇふュョの◆あ☉やテ$⁵オPし◀そiもこ☉$れヒオ♥]Fふすzッ😐∧クiヒvやk}🐱\\{お_",1,1>>>16,0
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,16,16,-8,1,0,8,46,\^x4 \^x4,,,,0,0,3,6,94,0x.0040,16,21,21,-8,-1,-1,8,46,\^x4 \^x4\+7f,,,\+hh,0,0,6,6,28,0x.0200,16,18,18,-8,-1,-1,8,46,\^x7 \^x4\+7f,,,\+hh,0,0,5,5,1,0x.0100,8,19,19,-8,-2,-2,8,46,\^x7 \^x4\+7f,,,\+hh,0,0,1,1,1,0x.0010,0,16,16,-8,1,0,8,46,\^x7 \^x4,,,,0,0,6,6,93,0x.0200,0,18,18,-8,-1,-1,8,46,\^x7 \^x4\+7f,,,\+hh,0,0"
for i=1,#q,18 do
 local w,h,cn,f,kt,t0,t1,tx,r0,r1,ry,oc,pre,gap,mid,post,tr,mk=unpack(q,i)
 local k=0
 oc="\^"..chr(oc)
 for j=1,cn do
  local rows,o,m,ks,a,b,v={},"","","",f,~0,1>>>16
  for l=5000,5031 do
   if (bit(l)>0) break
   v+=v+(bit(5100)>>>27)
  end
  k+=v
  for y=1,h do
   local cur,e=0,y\h<<8
   for s=18,19-w,-1 do
    cur|=bit(e+(cur<<s&3)+(a<<s&124)+(b<<s&128))>>>9+s
   end
   rows[y]=cur b=a<<3 a=cur<<2|f
  end
  for y=r0,r1,ry do
   if (y>r0) o..=mid
   for t=t0,t1,tx do
    o..=oc
    for l=y,y+7 do
     local e=(rows[l] or 0)<<t&255
     o..=chr(e)
    end
    o..=gap
   end
  end
  for t=kt,16,8 do ks..=chr(k<<t&255) end
  g[ks]=pre..o..post
  u[ord(ks)]=#ks+tr
  if (j%64<1) for i,v in pairs(n) do n[i]=v\2+1 end
 end
end
local H,P,Q="\^y8","\|h","\|f"
rawset(_ENV,"print",function(...)
 local s=...
 local o,i,j,c,f,a="",1,1,ord(s)
 while c do
  local n,k=u[c]
  if c<16 then
   local e,l=c==6 and ord(s,i+1),0
   n=(ord("z21112000002100000000000000000000z000000000081800000000000@@0000z0000000000000000000000000000000000110100020000300110000110",(e or c)+1) or 48)-48
   if (e) l=1
   if (n>20) n=#s
   if (c==7) repeat n+=1 until (ord(s,i+n) or 32)==32
   n+=l+1
   if e==102 then
    k=""
    if (f) a=ord(s,i+2)==48
   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t=sub(s,i,i+n-1)
   k=g[t]
   if not k and n>=2 then
    k=""
    n=1
    while n<u[c] and (ord(s,i+n) or 0)\64==2 do n+=1 end
   end
  end
  if k and not f then
   f,i,j,o=1,1,1,""
  else
   if k then
    o..=sub(s,j,i-1)..k
    j=i+n\1
   elseif f and c>15 then
    o..=sub(s,j,i-1)..P..chr(c)..Q
    j=i+1
   end
   i+=(n or 1)\1
  end
  c=ord(s,i)
 end
 if f then
  return _p(H..o..sub(s,j),select(2,...))
 end
 return _p(...)
end)
end
