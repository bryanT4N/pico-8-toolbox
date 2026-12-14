do
local g,u,_p={},{},print
local n,d,p,r,c={},"\0ね%アうはユ¹◀;ムXま□\rょ⧗オ「⬇️eサBクr-へa⁸ウ◝dれ⌂¥しラ‖*」ッz‖ヨ@れハソ<そし○cᶜ¥h🐱▥vl⁙イfソs_ᵇ:Dひ◀B?:xDち]ルな6w9う|░ワH‖░_ゃさメ7ワほは░`クᶠま^リめG➡️?す◝`cD\"ウGルオ♪⁷‖`3}□▤ハTオOッア★ス゛B`テレ♪きよ³ラメ6ˇ•8ッし▶7D/p6タ\rnみ]<3{ホu∧もる♥は➡️+ほヲ▒ぬロヒgんの>ま¹⁶,きマロせw}◆bャオリに゜∧	■▮あを2ヲEト5゜:?❎y|Gツ「N\"lッX:o⌂⁙フム⁷Fょ³(Hりふは⁘テ✽ナ5ナそンケお9を%ら(E◀れ>M`_[めタ6>🐱ておタうツゅZm●ち|mム\0ャf$3😐□~yへ¥Rタ…ムウッ⬆️ᵉi⌂Nろ>まメc○]•へn@SW」テむ▥やをQvoヌユvQせE:たaせp⬇️^ア「ˇま&tヌらんつm★ˇカとYPE。フ³;\r#え	?ぬらᵉヲpョ、($゛ᶠ▶🅾️➡️ナミCッ⁙'り,³ニ◜シHゅ◝•f\"M ハ>%웃Rヌふmゃ.¹わヨ★+ンもム▶•◀ャ▮+ハ🅾️⧗░き★jヨ-⁶(やえミfᵇイ7_∧、シちフᵇけロPコuゅシケ゜dみけo'?ウBm#キケVzoノ)☉Bp😐れテIカ\0ュhル?っスれ\"ハヘ\\\"は0³み▥ト#ょE▒ネ、JYス]⧗-にa6キ|/G▶❎}うホフワうワ??、▶っナ■わK¹「.Y\nSえ-クヨ²コそリをb:▤⧗フhaリう□アョZ¥‖Zowな,kVL■pはヤJこ*カ⁴\rksめ✽い/て⁴け?り゜7ヘきせひめ4◆◝²に({9…゜¥8J$い•GCy)セニ⧗Y¥3キ3ᵉn▒しネ5?G⧗ヲ」ム「|█うUy#⁘¥wかあ◀|eシッ⁙」ほけわO,ミ}wレ♥」(」,ヲH=Aみ|xS4K⁵j•こ▮なろ⧗▤\"コ⁘5vタてねノ(H'dテs.vカき@♥ねk.ckLあRᵇv.▶◜ョ<よる2♪Dねて…6²な🐱カ}Mラ	テはj =S\rチユ웃っ▤◜🐱「W‖ほ、Jᵉ8○よm?r4`ッ,JえせシPゆ)➡️F1なIか🅾️M▶さ,<ヨれなヨヲBナヘ}*w「⁵めヌPzK<yレ■おさマdfニjuやロ█¹テVはよセ゜いlルo⁘◝sた<4ヘて:¥まu➡️◝ノキEpSヲんC|~fはふ♥。Mzュャのむョ(ャe<ムルV6シp⁵tOSけ ❎{\rノニチ☉せち⬇️sdWスタのヒ⬆️⌂🅾️_れくmヘろアアお³o♪.゛チフ▥7▒:ゆX%DもぬOせD゜ャヌャリ▶めキムく*む{F(レツ_Eる?Xイ⬆️♥cり○ホ웃な★hクも¥T(5$わ゛▤Nk▒キッケ-ツ.いル²⁷:ひ8⁸O▤}$フと`5Bひまᵉトとこ⁴\r;🅾️sま1モツ⁙+れc./りわ6トウXッR。ゃeb/l▶xᶠU웃あ'わめᶠろ~⬆️めうr♥♪A「⁷ うXPツ_pbヌr◀iソのNハ✽b⁸オf♪ a*m:c オ,チ▒ッoちA✽mつヲo☉⁶Mテ🐱u;Jfc•ぬキ\nˇわ★めヲ_⁘ ;へ<kキに|I`゜@スふ?ᵉ★`¹へ9◆た!あソト🐱テふヨケめ⁷\\チᶠ¥む>⬅️BょYコ²_◀ょセ\0んT「Sヲ!lv,⌂Bチへるラ⁘T✽",1,1>>>16,0
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,16,16,-8,1,0,8,46,\^x6 \^x4,,,,0,0,5,11,94,0x.0100,16,19,19,-8,-4,4,8,46,\^x6 \^x4\+7c,,\+8o,\+hc,0,0,11,11,21,0x.4000,16,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0,11,11,23,0x.4000,16,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,.5,0,11,11,1,0x.4000,8,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0,1,1,1,0x.0010,0,16,16,-8,1,0,8,46,\^xc \^x4,,,,0,0,11,11,93,0x.4000,0,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0"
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
local H,P,Q="\^yc","\|l","\|b"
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
    t=chr(c)
    k=g[t]
    if k then
     n=1
     if (a) k=nil
    end
   end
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
