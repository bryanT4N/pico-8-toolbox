do
local g,u,_p={},{},print
local n,d,p,r,c={},"\0ねめkヘz[Jテおモ5ケ0ャSB◀•ム&¹ろ%⁶も웃H゜⁙ra゛Fソ□^_シaほチスe<|ュホク⁙ヒyoな⁴⬅️kナらか◀3`jン\rい\rlˇ,▒せ@♥>…L。せXケひコ~>ほ‖ルタ.ん/▥e[=∧²カ`	⁙wKきにハpヲオふケ!|Fてっ!す8ムな▒タロ⁘yなナ⁘ろは▶Caクまわ.シrメシ1✽pᶜpみえソ!+✽は\0~²き…ム}⌂zうてメニちね=ᵉらもorのG)ヌ。Hむほd-へね⧗レj'ンfノH▶	➡️むオew\n░⁷ワれR!「d9ャh、:ョキ!ホセsぬ◝/しカg)5゜8お'ャ,I$ホ^l¥ゃYG>mL0⁵➡️れ➡️5,Wそ.ᶠFュ■゜のケIたu}▥◝★ニ (⁷こネ{うv⌂ム□ほヤ_⌂H2|@ムふqてy`S.イoら$∧89‖ヨレチナフャ‖ク+⁸D\"ᵇ🐱~◀Hˇ{こ➡️⬇️よセ⁘。ンDれ「oラ▥ルょ⧗ˇクFめへXれかF▶&k$よラク6?0せれ>zやフC•」*ろイょ∧❎•◝\nに`◝x░2|#ᵇ1iえ~ウナ…メ,ャ9わさタんルNは[ミ6ろB998⬆️♥Xュツ%Qモ⬅️\nq⁶⁘ユ*:q4xチすウひ	イのまAwkノ(p★<るョt{■ワロウ❎^:X²っ]9⧗8#ムやケkj5ホ▒⬇️みク7#ホて⧗S\0ケハ(ハきヤセ⌂シᵉちT;}ゅaL♪ニOオ◝)p♪3フvけかアサRユ⁴▮H1ゆヲ=FQ\0れn、K🐱]⁙m♥E^チ2*0*.きrQサ∧³フ⁙ネ░ラWB>な?゛ふ▥ンフrむあ▤¹ウ゛ヌ⁵@ま o'と🅾️Oン◜░そス!(‖さ♪ふすユへF⁵ノか^ル…ろろャヤ•ちは웃サタ、W✽$⬇️セaいᵉ⁵る∧◆¥け7Fっのˇヤセを)4#うkょᶜ」²5⁷に_ツラ@?⁴¹▒キM y,ˇM▮エLノ<cな\rル\rJチせB![し~B➡️め5、♥わシた\"て>ウネメ■ゆン<るり∧\"カせサちね?;んᵇ80と❎\\☉ンjDリは⬅️シᶜ-*fD▒くeニかの^え\0Y}やせ✽¥1ホxら9ッつIハy)ヌっ.オやほ◝リ=nリにんa▶ひ|mbリᶠ\nᶠ⁘ヤニsウs9⬆️7ネeル[そる☉ひ♥をる3きuま⬇️て|[うウˇ[c…ね⁙゜J,vレッ\0",1,1>>>16,0
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,18,18,-8,1,2,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,0,1,5,7,115,0x.0100,16,18,18,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,0,1,5,7,7,0x.0100,16,18,18,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,.5,1,2,7,1,0x.0020,8,19,19,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,0,1,1,1,1,0x.0010,0,18,18,-8,1,2,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,0,1,5,7,93,0x.0100,0,18,18,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\+8h,\|f,0,1"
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
local H,P,Q="\^y8",split("\|i|\|i|\|h \^d0\+ch\^-#|\|h\^x8 \^x4\^d0\+8h\^-#|\|h\^-i \^d0\^i\^y1\-c \^y7\+ch|\|h\^-i\^x8 \^x4\^d0\^i\^y1\-8\^x8 \^x4\^y7\+8h|\^-u \^d0\+ci\^y7\^u|\^-u\^x8 \^x4\^d0\+8i\^y7\^u|\^-u\|h \^d0\+ch\^-#\^y7\^u|\^-u\|h\^x8 \^x4\^d0\+8h\^-#\^y7\^u|\^-u\|h\^-i \^d0\^i\^y1\-c \^y7\+ch\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y1\-8\^x8 \^x4\^y7\+8h\^u|\|i\^y7\^u","|",false),split("\|e|\|e|\^#\|e|\^#\|e|\^y8\|e|\^y8\|e|\^y8\|e|\^y8\|e|\^y8\^#\|e|\^y8\^#\|e|\^y8\|e|\^y8\|e|\^x4\^-u\^y8\|e","|",false)
rawset(_ENV,"print",function(...)
 local s=...
 local o,i,j,c,r,w,f,a="",1,1,ord(s),"",{}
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
    if (f) a=ord(s,i+2)==48
   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t,v=sub(s,i,i+n-1),f and w[105]
   k=v and g[v..t] or g[t]
   if k then
    k=sub(k,1,24)..(w[117] and "\b"..P[13]..sub(k,10,13)..Q[13] or "")..(v or "")..sub(k,25)..(w[111] and "\^-o"..sub(k,25) or "")..r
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
    o..=sub(s,j,i-1)..P[t]..chr(c)..Q[t]..r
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
