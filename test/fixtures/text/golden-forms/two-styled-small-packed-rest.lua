do
local G,u,_p={{},{}},{},print
local n,d,p,r,c,m={},"",1,1>>>16,0,split"768,64,8832,64,6738,64"
for i=1,#m,2 do d..=chr(peek(m[i],m[i+1])) memset(m[i],0,m[i+1]) end
d..="せw}◆bャオリに゜∧	■▮あを2ヲEト5゜:?❎y|Gツ「N\"lッX:o⌂⁙フム⁷Fょ³(Hりふは⁘テ✽ナ5ナそンケお9を%ら(E◀れ>M`_[めタ6>🐱ておタうツゅZm●ち|mム\0ャf$3😐□~yへ¥Rタ…ムウッ⬆️ᵉi⌂Nろ>まメc○]•へn@SW」テむ▥やをQvoヌユvQせE:たaせp⬇️^ア「ˇま&tヌらんつm★ˇカとYPE。フ³;\r#え	?ぬらᵉヲpョ、($゛ᶠ▶🅾️➡️ナミCッ⁙'り,³ニ◜シHゅ◝•f\"M ハ>%웃Rヌふmゃ.¹わヨ★+ンもム▶•◀ャ▮+ハ🅾️⧗░き★jヨ-⁶(やえミfᵇイ7_∧、シちフᵇけロPコuゅシケ゜dみけo'?ウBm#キケVzoノ)☉Bp😐れテIカ\0ュhル?っスれ\"ハヘ\\\"は0³み▥ト#ょE▒ネ、<、れ²nん23_⬆️9え]す⁸U[^さxふあWヲ░³」pュC…q|c@\rg('▶♪か5‖コu%メ○Qミᵇ5'いg!D;⁙◝ゅOう。セ!(マ7■ン_かvえなeョをム¹FOわもへ⁶くかめ2あ◝f_ ミ⬆️ゃEワ³シつハL▒	ᵉ▥_ノPる\nス⬇️ノTなヲ\n⬆️¥ャ⬅️2ᵉあ:◀]わ웃n♪Q「ぬうXめNホヘS5テ[れもれz⬅️Hとょろワw~ま⧗5v⧗%kBc∧る⁷Wウらたひョサm☉3h♥タゆVツ[🅾️xルᶜPっいエ⁶uHたᶠl7ッ•~やアュ➡️フそᵉ(=Suxᶠ#カ5よ‖i5◜シをとlHヤ\r⁴GZゃ⬆️を⁸ネ,ヌレ◝UW◜く+웃¥▒ᶜ\"웃…やるa6ルャ0웃➡️っ웃gんT▤ワ。IBnミBJ❎⁵TキO‖ウY⁸¥ヨおルs、ソのコの3Hさヤ4クgyツもトコˇHcLR'hレキ):ツう⌂▶y◜⬅️yeR゜ねヘス⬅️ま∧リ2▮と'ロウKマゃマアクHp▒8、*y⬇️ムむ.yユひ¹▤Yュ3jsモ~3ハGノヘq\nウつb]うサ,CニすO!ツ▮A、フ⁵$タ⁙なˇナコp^-こ◆0▥¥[Oクける😐アフほX)8せぬsウぬ⁷R⁴え⧗や>□ゆ*お9⬇️ˇムカ、♥ツヨ;ュヘrチ、&ᵇサ]9|⁴マヒbレ' Fわ\\ヲ★…ᵇ3ワゅょ⁸Oミえ⬅️ユか$tゆホˇれᵇ~☉>ˇ²j!@■ト~j🅾️チふ゛ニT|+こタnᵉふxそ\rキ¹nミリあKをqmカ^>#hGなFてキレユはいYシをユr◀NミNキ&□ᵇリアけム「シ²%ュき‖nン⬆️UBq7ぬぬ{²\0Dしエp⁶⁶゜あャトゃっsてzzdコ」⧗サt';チfj^の@44◝ょかヤI⬇️フま⌂6Wえ◝▮⁙ハ▮e❎³#ふ9フ4Db,tT9_N○Iq&オ\0"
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
local q=split"1,1,1,0x.0010,16,18,18,-8,1,6,5,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8l,\|b,0,1,2,5,11,94,0x.0100,16,18,18,-8,0,5,5,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8l,\|b,0,1,2,11,11,21,0x.4000,16,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\+6l,\+jb,0,0,2,11,11,7,0x.4000,16,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\+6l,\+jb,.5,0,2,1,1,1,0x.0010,16,19,19,-8,1,4,3,46,\^-i\^-u\+gh\^x5 \^x4\|f\^-#\^d0\-8,,\+8j,\|d,0,3,1,4,9,4,0x.0080,16,19,19,-8,0,3,3,46,\^-i\^-u\+gh\^x5 \^x4\|f\^-#\^d0\-8,,\+8j,\|d,0,3,1,11,11,1,0x.4000,8,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\+6l,\+jb,0,0,2,1,1,1,0x.0010,0,17,12,-5,1,6,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\+6l,\+jb,0,0,2,11,11,93,0x.4000,0,17,12,-5,0,5,5,46,\^-i\^-u\+gh\^xc \^x4\|f\^-#\^d0\-3,\-d,\+6l,\+jb,0,0,2,9,8,5,0x.1000,0,17,14,-3,-1,2,3,46,\^-i\^-u\+gh\^xa \^x4\|f\^-#\^d0\-5,\-b,\+aj,\+ld,0,0,1"
for i=1,#q,19 do
 local w,h,cn,f,kt,t0,t1,tx,r0,r1,ry,oc,pre,gap,mid,post,tr,mk,z=unpack(q,i)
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
  G[z][ks]=pre..o..post
  if (mk>0) G[z]["\^i"..ks]=pre..m..post
  u[ord(ks)]=#ks+tr
  if (j%64<1) for i,v in pairs(n) do n[i]=v\2+1 end
 end
end
local g0,H,P,Q=G[2],{"\^ya","\^yc"},{split("\|j|\|j|\|h \^d0\+ci\^-#|\|h\^x8 \^x4\^d0\+8i\^-#|\|h\^-i \^d0\^i\^y2\-c \^y8\+ci|\|h\^-i\^x8 \^x4\^d0\^i\^y2\-8\^x8 \^x4\^y8\+8i|\^-u \^d0\+cj\^y8\^u|\^-u\^x8 \^x4\^d0\+8j\^y8\^u|\^-u\|h \^d0\+ci\^-#\^y8\^u|\^-u\|h\^x8 \^x4\^d0\+8i\^-#\^y8\^u|\^-u\|h\^-i \^d0\^i\^y2\-c \^y8\+ci\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y2\-8\^x8 \^x4\^y8\+8i\^u|\|j\^y8\^u","|",false),split("\|l|\|l|\|h \^d0\+ck\^-#|\|h\^x8 \^x4\^d0\+8k\^-#|\|h\^-i \^d0\^i\^y4\-c \^y8\+ck|\|h\^-i\^x8 \^x4\^d0\^i\^y4\-8\^x8 \^x4\^y8\+8k|\^-u \^d0\+cl\^y8\^u|\^-u\^x8 \^x4\^d0\+8l\^y8\^u|\^-u\|h \^d0\+ck\^-#\^y8\^u|\^-u\|h\^x8 \^x4\^d0\+8k\^-#\^y8\^u|\^-u\|h\^-i \^d0\^i\^y4\-c \^y8\+ck\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y4\-8\^x8 \^x4\^y8\+8k\^u|\|l\^y8\^u","|",false)},{split("\|d|\|d|\^#\|d|\^#\|d|\^ya\|d|\^ya\|d|\^ya\|d|\^ya\|d|\^ya\^#\|d|\^ya\^#\|d|\^ya\|d|\^ya\|d|\^x4\^-u\^ya\|d","|",false),split("\|b|\|b|\^#\|b|\^#\|b|\^yc\|b|\^yc\|b|\^yc\|b|\^yc\|b|\^yc\^#\|b|\^yc\^#\|b|\^yc\|b|\^yc\|b|\^x4\^-u\^yc\|b","|",false)}
rawset(_ENV,"print",function(...)
 local s=...
 local o,i,j,c,g,z,q,r,w,f,a="",1,1,ord(s),g0,2,0,"",{}
 while c do
  local n,k=u[c]
  if c<16 then
   local e,l=c==6 and ord(s,i+1),0
   n=(ord("z2.112000002100000000000000000000z0/000000008.800000000000@@0000z000000000000000000000000000000000/1.0100/20000,00110/00.10",(e or c)+1) or 48)-48
   if (e) l=1
   if n<0 then
    n=-n-1
    if f then
     local t=sub(s,i,i+n+l)
     r..=t
     w[e or 35]=t
     if (e==45) w[ord(s,i+2)]=nil
    end
   end
   if (n>20) n=#s
   if (c==7) repeat n+=1 until (ord(s,i+n) or 32)==32
   n+=l+1
   if e==102 then
    k=""
    local t=ord("\255\2\1",(ord(s,i+2) or 0)-47)
    if f then
     a=t==255
     if (G[t]) k=Q[t][1]..P[z][1]..H[t] g,z=G[t],t
    end
   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t,v=sub(s,i,i+n-1),f and w[105]
   k=v and g[v..t] or g[t]
   if k then
    q=max(q,z)
    k=sub(k,1,24)..(w[117] and "\b"..P[z][13]..sub(k,10,13)..Q[z][13] or "")..(v or "")..sub(k,25)..(w[111] and "\^-o"..sub(k,25) or "")..r
   elseif n>=2 then
    k=""
    n=1
    while n<u[c] and (ord(s,i+n) or 0)\64==2 do n+=1 end
   end
  end
  if k and not f then
   f,i,j,o,q,r,w=1,1,1,"",0,"",{}
  else
   if k then
    o..=sub(s,j,i-1)..k
    j=i+n\1
   elseif f and c>15 then
    local t=(w[105] and 5 or w[35] and 3 or 1)+c\128+(w[117] and 6 or 0)
    o..=sub(s,j,i-1)..P[z][t]..chr(c)..Q[z][t]..r
    j=i+1
   end
   i+=(n or 1)\1
  end
  c=ord(s,i)
 end
 if f then
  if (q<1) q=z
  return _p(H[2]..Q[2][1]..P[q][1]..o..sub(s,j)..Q[q][1]..P[z][1],select(2,...))
 end
 return _p(...)
end)
end
