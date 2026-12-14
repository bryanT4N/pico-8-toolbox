do
local g,u,_p={},{},print
local n,d,p,r,c,m={},"",1,1>>>16,0,split"768,64,8832,64,6738,64"
for i=1,#m,2 do d..=chr(peek(m[i],m[i+1])) memset(m[i],0,m[i+1]) end
d..="せw}◆bャオリに゜∧	■▮あを2ヲEト5゜:?❎y|Gツ「N\"lッX:o⌂⁙フム⁷Fょ³(Hりふは⁘テ✽ナ5ナそンケお9を%ら(E◀れ>M`_[めタ6>🐱ておタうツゅZm●ち|mム\0ャf$3😐□~yへ¥Rタ…ムウッ⬆️ᵉi⌂Nろ>まメc○]•へn@SW」テむ▥やをQvoヌユvQせE:たaせp⬇️^ア「ˇま&tヌらんつm★ˇカとYPE。フ³;\r#え	?ぬらᵉヲpョ、($゛ᶠ▶🅾️➡️ナミCッ⁙)け[ホス.2うせぬm`こ2み▶るキく⬆️xPコ➡️も⁶Ks³▤4&⁶∧めdIりヒ♪□hス7ッdめモnfまd$ぬろわよV✽;_\0み。ˇ(fHサ⁙ン∧]%「oYセ⁶93ヨくえきq/せ◀&ケ🅾️yヒ⬆️▥みノテキをD.カ$ˇ^.vムˇ IB@jd◜ト😐I⬆️7⬇️P□ノナnツエyめんuSzを`mけ✽ルノ ᵉc★ヨ◜ツlシ。+?ゃc0はd⧗かg◀	\rそK+░ロ\nd,▮そらラ⁘\0⁙わˇbtる]uZミxツキ8?l■え■'🐱uい⬇️たち■せwˇにノ‖b⧗あラエ]8⧗ろA[リョ;FQE◝!>█0✽♥{sき`•GNM⁷1⧗…み▒\\ルᵇuNそロし⬇️r\"\nやsみそソ$、=dほ¥あ🅾️>レへレᶠ\0Cア|%し⧗やネ¹	ス●セひホョま「▤の_🐱ワマ▒oyフV+ニI!ヌさfdた$⧗ョ■Oは~ス‖オやublワょチY'\\わBᵇ8◆ナz-ケ8トめひルれ➡️「¥2ハE\\」|むス'LC☉○/ヤくD♥ヤヒ*エ🐱ユD█きに⁵はレ◜やᶠDメCわ♥z⬆️G=やキ7サ♪6sを{9¹m4y⬅️;dO:✽bョ,😐1ソ▮へマAろけ🐱r▥ˇ\0ふd²Q{チさ+/ぬ⁵M➡️ヒイけコつ}='ᵇIフᵇへ\nB<⬅️オGEお,░⁶⁶07をᶜ.えほFミナ#Oルてョミ¥るるャフソうっ hけう\rOy:)•え_きI;ソリこ[ᵉ➡️メᶠ⬇️○eさ▒n³えれサめZ⁙ネの✽⬆️なヲ{&にカおム9✽QCtマメいあけ゛ほッワュゆひし▤れ#▒オレワ▥つ⁵yワ😐²PめコQン|▒Kc。と▒…ひめ>ュ\rd¥シ+ゆノゆタホ웃ッ⬇️スふ3⬅️pロま+^モEョ⁸%ケ³⧗ほへみrう➡️Iぬ♥u▤★ゅxむ웃⁴qWtハZ`▤Rミ;む	ム9🐱$▥に;スト◀ノゅゆニ▶#ツ>■●:リ=Q>DB…khねE、🅾️w🐱、ッノう,❎	`もよ、⁴*。⬇️`あう³◜ヤくロ?lそᵉヘつ♪1なラ⌂'4Mゆus▥ろま\rムせイヲm▥オゆイj¥)⬆️コTき⧗ょ?l●a‖ロB░$웃x8R /▮コUzれ4カ\n⬆️ッᶜ⬅️Cもテム█トョl○ᶠ‖p5ネD□と²QャロレR⁙まみふ2チ▶かR"
local l=reload
rawset(_ENV,"reload",function(...)
 local v,d,s,n,f=l(...),...
 if not f then
  d=d or 0 s=s or 0 n=n or 0x4300
  for i=1,#m,2 do
   local a,e=max(s,m[i]),min(s+n,m[i]+m[i+1])
   if (a<e) memset(d+a-s,0,e-a)
  end
 end
 return v
end)
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,18,18,-8,1,6,5,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|l,\|b,0,1,5,11,94,0x.0100,16,18,18,-8,0,5,5,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|l,\|b,0,1,11,11,28,0x.4000,16,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\-6\|l,\-j\|b,0,0,11,11,16,0x.4000,16,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\-6\|l,\-j\|b,.5,0,11,11,1,0x.4000,8,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\-6\|l,\-j\|b,0,0,1,1,1,0x.0010,0,17,12,-5,1,6,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\-6\|l,\-j\|b,0,0,11,11,93,0x.4000,0,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\-6\|l,\-j\|b,0,0"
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
local H,P,Q="\^yc",split("\|l|\|l|\|h \^d0\-c\|k\^-#|\|h\^x8 \^x4\^d0\-8\|k\^-#|\|h\^-i \^d0\^i\^y4\-c \^y8\-c\|k|\|h\^-i\^x8 \^x4\^d0\^i\^y4\-8\^x8 \^x4\^y8\-8\|k|\^-u \^d0\-c\|l\^y8\^u|\^-u\^x8 \^x4\^d0\-8\|l\^y8\^u|\^-u\|h \^d0\-c\|k\^-#\^y8\^u|\^-u\|h\^x8 \^x4\^d0\-8\|k\^-#\^y8\^u|\^-u\|h\^-i \^d0\^i\^y4\-c \^y8\-c\|k\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y4\-8\^x8 \^x4\^y8\-8\|k\^u|\|l\^y8\^u","|",false),split("\|b|\|b|\^#\|b|\^#\|b|\^yc\|b|\^yc\|b|\^yc\|b|\^yc\|b|\^yc\^#\|b|\^yc\^#\|b|\^yc\|b|\^yc\|b|\^x4\^-u\^yc\|b","|",false)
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
   if not k and n>=2 then
    t=chr(c)
    k=v and g[v..t] or g[t]
    if k then
     n=1
     if (a) k=nil
    end
   end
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
