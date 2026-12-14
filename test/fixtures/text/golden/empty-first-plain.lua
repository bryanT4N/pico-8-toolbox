do
local G,u,_p={{},{}},{},print
local n,d,p,r,c={},"\0ね%アうはユ¹◀;ムXま□\rょ⧗オ「⬇️eサBクr-へa⁸ウ◝dれ⌂¥しラ‖*」ッz‖ヨ@れハソ<そし○cᶜ¥h🐱▥vl⁙イfソs_ᵇ:Dひ◀B?:xDち]ルな6w9う|░ワH‖░_ゃさメ7ワほは░`クᶠま^リめG➡️?す◝`cD\"ウGルオ♪⁷‖`3}□▤ハTオOッア★ス゛B`テレ♪きよ³ラメ6ˇ•8ッし▶7D/p6タ\rnみ]<3{ホu∧もる♥は➡️+ほヲ▒ぬロヒgんの>ま¹⁶,きマロせw}◆bャオリに゜∧	■▮あを2ヲEト5゜:?❎y|Gツ「N\"lッX:o⌂⁙フム⁷Fょ³(Hりふは⁘テ✽ナ5ナそンケお9を%ら(E◀れ>M`_[めタ6>🐱ておタうツゅZm●ち|mム\0ャf$3😐□~yへ¥Rタ…ムウッ⬆️ᵉi⌂Nろ>まメc○]•へn@SW」テむ▥やをQvoヌユvQせE:たaせp⬇️^ア「ˇま&tヌらんつm★ˇカとYPE。フ³;\r#え	?ぬらᵉヲpョ、($゛ᶠ▶🅾️➡️ナミCッ⁙'り,³ニ◜シHゅ◝•f\"M ハ>%웃Rヌふmゃ.¹わヨ★+ンもム▶•◀ャ▮+ハ🅾️⧗░き★jヨ-⁶(やえミfᵇイ7_∧、シちフᵇけロPコuゅシケ゜dみけo'?ウBm#キケVzoノ)☉Bp😐れテIカ\0ュhル?っスれ\"ハヘ\\\"は0³み▥ト#ょE▒ネ、b゜ヲひマ█\n∧Yむこモ⁸▤⁶ョあラ゜へ▮ヒU]ミT∧キb'B\rらま✽du*>あ⁙k²W⬅️?も⁷■M7シ◝⁶さ;ゃケやとコヘJbQヒちᵇGV⬇️<らゆお'ix3R⁶b▮░웃9っQᵉヒス7◜サ\0\rZめ、えK🅾️○jかG★ツZ¥	サᶜ-イロ◀ロる♥³wMレnツ。フ$>8⁴'っょあ/ゅレチ❎な▶L😐sょゆせlっツDる!めK?06ャけ☉アVま■HA⬆️Mん¹チ⌂Hᶠカkp…っへさま゛-オ*さュいルユuSレ‖オけしそ◀🐱웃そす9¹た9{5^ナfaS_b[▤るjツPCャちpe+っ☉Z\\`8エ♪ハQ⁶,●ヒ7aっYハ⧗\0イて□チXワて+Eく9⬅️⬅️t-⌂QᶜwD$うモmチサヌヌヤイ∧#Vる]_<もそ⌂ッdそツw•,せrA❎RU<、+コゆ2そラチぬ:60なヘテ\n3ゅさは[なU▶\n~トpGナヤ‖モヤ⁙kり%\nてwすoセHみおQAP゜fわL?Aチ•ゆシな9•⧗\\ネ「ヘ0~チ3エ○Y/$yさKlWうま1r♥は+セふLtいY5ト\rぬチほニコスkサをンンを⁙✽けpヤスRスFワゆら'て,い⁙んヒふ1E7なレY◀ャ♪🅾️ル▒²ヌ8ヤ*ヨ▒*U「e22‖O6vイ웃◝♥ᵇ=bかッ◜きK⁙⁴゜/⁙ナ+F☉=Y⬇️ねあつすvヨ:うい⁙Hラカロ▤>り1웃]?98⁶#FtみクかょEeYFvャe「●▒◜ゃ5◝Jくえ%!⬇️Q4「⁙なソ.2こp…✽ゅす▶qす~よqof2ウ。テ…o➡️Uけ⬅️\"●フx⬆️へ‖⁸•サコきGのoノ?マ「サ2@Jヲp⁙ト%zた\rス◀Hやっ",1,1>>>16,0
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,16,16,-8,1,0,8,46,\^x6 \^x4,,,,0,0,2,5,11,94,0x.0100,16,19,19,-8,-4,4,8,46,\^x6 \^x4\+7c,,\+8o,\+hc,0,0,2,11,11,21,0x.4000,16,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0,2,11,11,7,0x.4000,16,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,.5,0,2,11,11,1,0x.4000,8,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0,2,1,1,1,0x.0010,0,16,16,-8,1,0,8,46,\^xc \^x4,,,,0,0,2,11,11,93,0x.4000,0,21,13,-8,-4,4,8,46,\^xc \^x4\+0c\-f,,\+0o,\+hc,0,0,2"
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
  G[z][ks]=pre..o..post
  u[ord(ks)]=#ks+tr
  if (j%64<1) for i,v in pairs(n) do n[i]=v\2+1 end
 end
end
local g0,H,P,Q=G[1],{"\^ya","\^yc"},{"\|j","\|l"},{"\|d","\|b"}
rawset(_ENV,"print",function(...)
 local s=...
 local o,i,j,c,g,z,q,f,a="",1,1,ord(s),g0,1,0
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
    local t=ord("\255\1\2",(ord(s,i+2) or 0)-47)
    if f then
     a=t==255
     if (G[t]) k=Q[t]..P[z]..H[t] g,z=G[t],t
    end
   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t=sub(s,i,i+n-1)
   k=g[t]
   if k then
    q=max(q,z)
   elseif n>=2 then
    k=""
    n=1
    while n<u[c] and (ord(s,i+n) or 0)\64==2 do n+=1 end
   end
  end
  if k and not f then
   f,i,j,o,q=1,1,1,"",0
  else
   if k then
    o..=sub(s,j,i-1)..k
    j=i+n\1
   elseif f and c>15 then
    o..=sub(s,j,i-1)..P[z]..chr(c)..Q[z]
    j=i+1
   end
   i+=(n or 1)\1
  end
  c=ord(s,i)
 end
 if f then
  if (q<1) q=z
  return _p(H[1]..Q[1]..P[q]..o..sub(s,j)..Q[q]..P[z],select(2,...))
 end
 return _p(...)
end)
end
