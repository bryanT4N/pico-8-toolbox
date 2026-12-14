do
local g,u,_p={},{},print
local n,d,p,r,c={},"\0ねめkヘz[Jテおモ5ケ0ャSB◀•ム&¹ろ*K8⁵qqフ」h◝な●⁴•@Nヲ&k⁷~はョ❎ᵇ😐つ⁴ぬ⧗mさ▒クlテ⬅️の」~Bきk♥ア⁘~オフ🅾️ぬ9⁴Y	⁙くHᵉサせミふnJ]ᵇ◜3█4ウ\"ス\rそ0コレa☉あ゜テ゜◆ょあ ろ;キ웃はへa😐のユれか…チHハ▥゛ャ◜くオイアュせ\\め♪?■♥ᵉᵇッ⁴○VL∧,●れfキnBヌネw@ウ⧗/マ❎⧗WユやfeKの░⁴ソ\rnp\"ᵇのu▶.ョ∧いたせ•ニᶠx_iIめ=bおキホUFフサlホニC✽ヌ░Dレて‖[▤🅾️🅾️けfEᶠ…‖Q⬅️れ'ュ]、\0;ろᵇワdい>チり(★cネn1Nち¥jょ•ン▮nヲMんL、1³❎W」!>ョエロˇたpあ²Oや#3Rケj▒+ム9…クja」…▶れメ>◆まクrルlと{ヤOG\"⬅️⬅️せフさ`gsTt○せQオlッ✽🅾️c}ヤ;んゃ ヘい7¹さ゛v~ンえ▶ハき@m³L9とョもBコを^\0⌂んヤᶠつムュZfル□⬇️きIaン)⁵ˇF-▥P■の\\゛UKtの🅾️ょ`kaヌk⁶∧2よョ%ˇ{ほめみみ^dクケ‖の>-{る>•カ░モ@く∧Ywx゛Qzふミg▮!Dハ9アcサ:をュみゅFほゆにる🅾️ュ⬇️ワk⁴&リ1VGVュメわシ⁙:¥。い/TeXツる³テニ;\0]⁷♪ミBオ⌂つか゛タ⬆️ャんy❎て▮\rるルヨコlRタ▥の🅾️⧗よゆ:リ¹\0R♪ウ\\\nな⬅️rU'えたのメぬン▶😐3す!セ6NとdG▮ロcうoサ⁵Z□eG░●ᶠス#あ5*░‖ヌˇqち9☉PユDこhくょUシるヲ、ゅfタ7ヲ▒•v⁶⁘☉…ミ8あんなV?ョトd○ちにZ░せンュまxむニに`3ね⁙ヲ░タヌ3キ*しI\0ᵉMっ5∧uyヨᵇ^]L4Aろらるヤ😐K)き²ン3🐱T‖゜♥イvgチK#を⧗ルレなLるm8<ハそF8⁘Uちミょᶠ[2\\!█@Y4っ⁶^ニにケPB❎Lみにヨ5⧗c5<★ク+9ad■⁸しヌt■KPネねつ▥、⁵ハ★!☉Cや。サマnヲv⁸³nヒ◆	よ75タoIgひョあ	☉B+ミ웃かニユ}9⁵f…たもtめ■▥え9かゆ`😐9ほ(sᵉ¥R³N⁙(4オ{●ヘ⁸5∧ヲ⌂웃ひa\0",1,1>>>16,0
local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"1,1,1,0x.0010,16,18,18,-8,1,2,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,1,5,7,122,0x.0100,16,18,18,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,1,2,7,1,0x.0020,8,19,19,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,1,1,1,1,0x.0010,0,18,18,-8,1,2,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,1,5,7,93,0x.0100,0,18,18,-8,0,1,1,46,\^-i\^-u\+gh\^x6 \^x4\|f\^-#\^d0\-8,,\-8\|h,\|f,0,1"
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
local H,P,Q="\^y8",split("\|i|\|i|\|h \^d0\-c\|h\^-#|\|h\^x8 \^x4\^d0\-8\|h\^-#|\|h\^-i \^d0\^i\^y1\-c \^y7\-c\|h|\|h\^-i\^x8 \^x4\^d0\^i\^y1\-8\^x8 \^x4\^y7\-8\|h|\^-u \^d0\-c\|i\^y7\^u|\^-u\^x8 \^x4\^d0\-8\|i\^y7\^u|\^-u\|h \^d0\-c\|h\^-#\^y7\^u|\^-u\|h\^x8 \^x4\^d0\-8\|h\^-#\^y7\^u|\^-u\|h\^-i \^d0\^i\^y1\-c \^y7\-c\|h\^u|\^-u\|h\^-i\^x8 \^x4\^d0\^i\^y1\-8\^x8 \^x4\^y7\-8\|h\^u|\|i\^y7\^u","|",false),split("\|e|\|e|\^#\|e|\^#\|e|\^y8\|e|\^y8\|e|\^y8\|e|\^y8\|e|\^y8\^#\|e|\^y8\^#\|e|\^y8\|e|\^y8\|e|\^x4\^-u\^y8\|e","|",false)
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
