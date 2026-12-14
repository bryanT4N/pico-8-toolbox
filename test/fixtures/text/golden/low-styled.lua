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
local q=split"1,1,1,0x.0010,16,20,20,-8,1,2,1,46,\^-i\^-u\+gh\^x4 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,7,3,6,94,0x.0040,16,20,20,-8,0,1,1,46,\^-i\^-u\+gh\^x4 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,7,6,6,28,0x.0200,16,17,17,-8,0,1,1,46,\^-i\^-u\+gh\^x7 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,0,5,5,1,0x.0100,8,18,18,-8,-1,0,1,46,\^-i\^-u\+gh\^x7 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,0,1,1,1,0x.0010,0,17,17,-8,1,2,1,46,\^-i\^-u\+gh\^x7 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,0,6,6,93,0x.0200,0,17,17,-8,0,1,1,46,\^-i\^-u\+gh\^x7 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,0"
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
   if (y>r0) o..=mid m..=mid
   for t=t0,t1,tx do
    o..=oc m..=oc
    for l=y,y+7 do
     local e=(rows[l] or 0)<<t&255
     o..=chr(e) m..=chr(e|mk)
    end
    o..=gap m..=gap
   end
  end
  for t=kt,16,8 do ks..=chr(k<<t&255) end
  g[ks]=pre..o..post
  if (mk>0) g["\^i"..ks]=pre..m..post
  u[ord(ks)]=#ks+tr
  if (j%64<1) for i,v in pairs(n) do n[i]=v\2+1 end
 end
end
local H,P,Q="\^y8",split("\|h|\|h|\|h \^d0\-c\^-#|\|h\^x8 \^x4\^d0\-8\^-#|\|h\^-i \^d0\^i\^y8\-c|\|h\^-i\^x8 \^x4\^d0\^i\^y8\-8|\^-u \^d0\-c\|h\^y8\^u|\^-u\^x8 \^x4\^d0\-8\|h\^y8\^u|\^-u\|h \^d0\-c\^-#\^y8\^u|\^-u\|h\^x8 \^x4\^d0\-8\^-#\^y8\^u|\^-u\|h\^-i \^d0\^i\^y8\-c\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y8\-8\^u|\|h\^y8\^u","|",false),split("\|f|\|f|\^#\|f|\^#\|f|\^y8\|f|\^y8\|f|\^y8\|f|\^y8\|f|\^y8\^#\|f|\^y8\^#\|f|\^y8\|f|\^y8\|f|\^x4\^-u\^y8\|f","|",false)
local function sc(k,m)
 if (m<1) return k
 local o,i,c="",1,ord(k)
 while c do
  local v=c==6 and (ord(k,i+1)|2)==46 and 40 or ord("\4\4\9\10\14",c) or 4
  local t=sub(k,i,i+v\4-1)
  o..=t
  if ((m&v)>0) o..=t
  i+=v\4
  c=ord(k,i)
 end
 return o
end
rawset(_ENV,"print",function(...)
 local s=...
 local o,i,j,c,r,w,m,f,a="",1,1,ord(s),"",{},0
 while c do
  local n,k=u[c]
  if c<16 then
   local e,l=c==6 and ord(s,i+1),0
   n=(ord("z2.112000002100000000000000000000z0/000000008.800000000000@@0000z000000000000000000000000000000000/1.0100/20000,/011//0/.10",(e or c)+1) or 48)-48
   if (e) l=1
   if n<0 then
    n=-n-1
    if f then
     local t=sub(s,i,i+n+l)
     local x=ord(t,#t)
     local b=ord("\0\3\0\0\0\2\0\0\1",x-110) or 0
     r..=t
     w[e or 35]=t
     if (e==45) w[x]=nil
     m=m&~b|(e==45 and 0 or b)
    end
   end
   if (n>20) n=#s
   if (c==7) repeat n+=1 until (ord(s,i+n) or 32)==32
   n+=l+1
   if e==102 then
    k=""
    if (f) a=ord(s,i+2)==48
   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t,v=sub(s,i,i+n-1),f and w[105]
   k=v and g[v..t] or g[t]
   if k then
    k=sc(sub(k,1,24)..(w[117] and "\b"..P[13]..sub(k,10,13)..Q[13] or "")..(v or "")..sub(k,25)..(w[111] and "\^-o"..sub(k,25) or "")..r,m)
   elseif n>=2 then
    k=""
    n=1
    while n<u[c] and (ord(s,i+n) or 0)\64==2 do n+=1 end
   end
  end
  if k and not f then
   f,i,j,o,r,w=1,1,1,"","",{}
  else
   if k then
    o..=sub(s,j,i-1)..k
    j=i+n\1
   elseif f and c>15 then
    local t=(w[105] and 5 or w[35] and 3 or 1)+c\128+(w[117] and 6 or 0)
    o..=sub(s,j,i-1)..sc(P[t]..chr(c)..Q[t]..r,m)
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
