from pathlib import Path
from html import escape
import xml.etree.ElementTree as ET
R=Path(__file__).resolve().parents[1]/'public/illustrations/penny-lessons/flat-v2'
R.mkdir(exist_ok=True)
N='#19194e';P='#f5a0d0';D='#ed66b4';V='#903fce';L='#bfa0ed';B='#abe0f5';M='#a8e4d0';G='#ffc54a';W='#ffffff';F='#eeeef7'
def group(x,y,body,scale=1):return f'<g transform="translate({x} {y}) scale({scale})">{body}</g>'
def coin(x,y,r=15):return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{G}"/><circle cx="{x}" cy="{y}" r="{r*.64}" fill="#eea522"/>'
def star(x,y,scale=1,color=W):return group(x,y,f'<path d="M0-21 6-7 21-6 10 4 13 20 0 12-13 20-10 4-21-6-6-7Z" fill="{color}"/>',scale)
def house(x,y,scale=1):return group(x,y,f'<path d="M-36-5 0-36 36-5Z" fill="{V}"/><path d="M-27-8H27V35H-27Z" fill="{M}"/><path d="M-6 9H8V35H-6Z" fill="{N}"/><rect x="-19" y="3" width="11" height="11" rx="2" fill="{W}"/>',scale)
def card(x,y,scale=1):return group(x,y,f'<rect x="-42" y="-27" width="84" height="54" rx="10" fill="{V}"/><rect x="-30" y="-14" width="17" height="13" rx="3" fill="{G}"/><path d="M-30 13H0" stroke="{W}" stroke-width="5" stroke-linecap="round"/>',scale)
def jar(x,y,scale=1):return group(x,y,f'<path d="M-24-43H24V-31Q40-21 40-2V46Q40 58 26 58H-26Q-40 58-40 46V-2Q-40-21-24-31Z" fill="{B}"/><rect x="-28" y="-45" width="56" height="14" rx="7" fill="{L}"/>'+'<g class="saving-coin">'+coin(0,28,18)+'</g>',scale)
def calendar(x,y,scale=1):return group(x,y,f'<rect x="-42" y="-44" width="84" height="88" rx="10" fill="{F}"/><path d="M-42-24V-34Q-42-44-32-44H32Q42-44 42-34V-24Z" fill="{V}"/><path d="M-23-51V-34M23-51V-34" stroke="{N}" stroke-width="7" stroke-linecap="round"/><path d="M-26-8H25M-26 11H25M-26 30H5" stroke="{W}" stroke-width="7" stroke-linecap="round"/>'+star(14,15,.65,G),scale)
def receipt(x,y,scale=1):return group(x,y,f'<path d="M-34-48H34V51L23 44 12 51 0 44-12 51-23 44-34 51Z" fill="{F}"/><rect x="-22" y="-32" width="44" height="11" rx="3" fill="{V}"/><path d="M-21-6H21M-21 9H13M-21 24H21" stroke="{L}" stroke-width="5" stroke-linecap="round"/>',scale)
def groceries(x,y,scale=1):return group(x,y,f'<path d="M-14-22Q-23-69-9-64-4-88 7-63 25-80 24-51L12-15Z" fill="{M}"/><path d="M7-20 24-64Q31-78 40-70 46-64 39-51L24-15Z" fill="{G}"/><circle cx="-16" cy="-27" r="16" fill="{D}"/><path d="M-38-26H38L29 45H-29Z" fill="{B}"/><path d="M-16-26V-35Q-16-49 0-49T16-35V-26" fill="none" stroke="{N}" stroke-width="6"/>'+star(0,10,.6,W),scale)
def headphones(x,y,scale=1):return group(x,y,f'<path d="M-32 15V-8A32 32 0 0 1 32-8V15" fill="none" stroke="{V}" stroke-width="13"/><rect x="-43" y="0" width="21" height="37" rx="10" fill="{L}"/><rect x="22" y="0" width="21" height="37" rx="10" fill="{L}"/>',scale)
def envelope(x,y,scale=1):return group(x,y,f'<rect x="-40" y="-23" width="80" height="52" rx="8" fill="{M}"/><path d="M-34-17 0 8 34-17" fill="none" stroke="{W}" stroke-width="6" stroke-linejoin="round"/>',scale)
def padlock(x,y,scale=1):return group(x,y,f'<path d="M-17-7V-23A17 17 0 0 1 17-23V-7" fill="none" stroke="{N}" stroke-width="9"/><rect x="-30" y="-10" width="60" height="52" rx="9" fill="{V}"/><circle cy="10" r="6" fill="{W}"/><path d="M0 10V23" stroke="{W}" stroke-width="5"/>',scale)
def penny(x,y,pose='point',scale=1):
 # Low, rounded quadruped silhouette. Four short hooves, a horizontal belly,
 # a snout and ears supply expression; Penny intentionally has no mouth.
 tail=f'<g class="tail" data-part="tail"><path d="M-69 29Q-108 35-96 12-83-4-78 12-79 21-87 15" fill="none" stroke="{P}" stroke-width="9" stroke-linecap="round"/></g>'
 far=f'<g fill="{D}"><rect x="-49" y="48" width="18" height="31" rx="8"/><rect x="15" y="48" width="18" height="31" rx="8"/><ellipse data-part="hoof" cx="-40" cy="79" rx="13" ry="9"/><ellipse data-part="hoof" cx="24" cy="79" rx="13" ry="9"/></g>'
 body=f'<g class="breath" data-stance="quadruped"><ellipse data-part="belly" cx="-16" cy="27" rx="64" ry="39" fill="{F}"/><ellipse cx="-20" cy="19" rx="48" ry="26" fill="{W}"/><path d="M30-5 48 17" stroke="{V}" stroke-width="10" stroke-linecap="round"/></g>'
 near=f'<g><rect x="-70" y="44" width="23" height="34" rx="9" fill="{F}"/><rect x="32" y="43" width="23" height="35" rx="9" fill="{F}"/><rect x="-70" y="65" width="23" height="11" rx="5" fill="{V}"/><rect x="32" y="65" width="23" height="11" rx="5" fill="{V}"/><ellipse data-part="hoof" cx="-58" cy="81" rx="15" ry="10" fill="{P}"/><ellipse data-part="hoof" cx="44" cy="81" rx="15" ry="10" fill="{P}"/></g>'
 face=f'''<g class="head" data-part="head"><circle cx="20" cy="-36" r="61" fill="{B}"/><ellipse cx="43" cy="-78" rx="8" ry="13" transform="rotate(-30 43 -78)" fill="{W}"/><circle cx="18" cy="-89" r="6" fill="{W}"/>
 <path d="M-18-53Q-38-101-10-89L7-72Z" fill="{P}"/><path d="M35-77Q60-111 63-80L57-52Z" fill="{D}"/><ellipse cx="23" cy="-32" rx="49" ry="44" fill="{P}"/><path d="M-22-75-12-81-5-65Z" fill="{D}"/>
 <ellipse cx="43" cy="-18" rx="27" ry="19" fill="{D}"/><ellipse cx="34" cy="-18" rx="4" ry="6" fill="{N}"/><ellipse cx="52" cy="-18" rx="4" ry="6" fill="{N}"/>
 <g class="blink" data-part="eyes"><circle cx="3" cy="-42" r="6" fill="{N}"/><circle cx="43" cy="-48" r="6" fill="{N}"/></g><ellipse cx="-11" cy="-23" rx="9" ry="6" fill="{D}"/></g>'''
 prop=('<g class="coin-nudge">'+coin(94,63,23)+'</g>') if pose=='coin' else ''
 return group(x,y,tail+far+body+near+face+prop,scale)
def ground(x1,x2,y):return f'<path d="M{x1} {y}H{x2}" stroke="{F}" stroke-width="5" stroke-linecap="round"/>'
def bucket(x,y,color,symbol):return group(x,y,f'<path d="M-37-38H37L31 44Q30 52 21 52H-21Q-30 52-31 44Z" fill="{color}"/><ellipse cy="-38" rx="38" ry="10" fill="{N}"/>'+symbol)
scenes={}
scenes['student-budget']=penny(92,179,'coin',.83)+bucket(232,190,M,'<path d="M-25 2 0-21 25 2H18V29H-18V2Z" fill="{W}"/><rect x="-5" y="12" width="10" height="17" fill="{M}"/>'.format(W=W,M=M))+bucket(323,190,V,star(0,10,.85))+jar(417,185,.8)+ground(185,461,243)
scenes['fixed-vs-variable']=penny(93,187,'point',.8)+house(253,128,.82)+groceries(397,134,.8)+coin(230,226,11)+coin(254,226,11)+coin(278,226,11)+coin(365,226,11)+coin(397,226,11)+coin(397,204,11)+coin(429,226,11)+coin(429,204,11)+coin(429,182,11)+ground(209,450,245)
scenes['needs-vs-wants']=penny(93,187,'point',.8)+f'<rect x="193" y="103" width="118" height="143" rx="24" fill="#edf8f2"/><rect x="327" y="103" width="128" height="143" rx="24" fill="#f2eafa"/>'+house(250,147,.65)+groceries(256,213,.42)+headphones(390,147,.65)+group(385,219,f'<rect x="-29" y="-13" width="58" height="27" rx="12" fill="{V}"/><path d="M-18 0H-6M-12-6V6" stroke="{W}" stroke-width="4"/><circle cx="14" r="4" fill="{G}"/>')
cells=''.join(f'<rect class="{"used-cell" if i==0 else ""}" x="{205+i*48}" y="128" width="40" height="81" rx="10" fill="{G if i==0 else F}"/>' for i in range(5))
scenes['credit-limit-utilization']=penny(92,187,'coin',.8)+cells+card(326,253,.65)
scenes['secured-card']=penny(93,187,'point',.8)+f'<rect x="199" y="135" width="102" height="106" rx="20" fill="{B}"/>'+coin(251,210,19)+padlock(251,150,.6)+card(386,147,.9)+receipt(387,233,.54)+ground(321,451,282)
scenes['avoid-interest']=penny(93,187,'point',.8)+receipt(251,168,.95)+calendar(385,147,.9)+coin(371,245,15)+coin(402,245,15)+coin(388,224,15)+ground(203,444,267)
umbrella=group(295,100,f'<path d="M-75 2A75 69 0 0 1 75 2Q50-17 25 2 0-17-25 2-50-17-75 2Z" fill="{M}"/><path d="M0-59V119Q0 139-19 139" fill="none" stroke="{V}" stroke-width="7" stroke-linecap="round"/>')
wrench=group(431,227,f'<path d="M-12-35Q-32-26-20-7L-40 26Q-43 36-34 40-25 44-21 34L1 2Q24 7 29-16L13-8 3-19 12-35Q-1-40-12-35Z" fill="{L}"/>',.65)
scenes['emergency-fund']=penny(93,187,'coin',.8)+umbrella+jar(330,204,.8)+wrench
scenes['automatic-saving']=penny(93,187,'point',.8)+envelope(231,168,.65)+calendar(332,164,.65)+jar(424,164,.63)+f'<path d="M268 171H290M367 171H390" stroke="{L}" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 10"/>'+ground(194,461,230)
MOTION = '''<style>
/* Each motion finishes within 3.6 seconds, then rests. No permanent loops. */
.lesson-props { animation: props-in .5s ease-out 1; }
.head { transform-box: fill-box; transform-origin: 55% 90%; animation: head-nod 3.6s ease-in-out 1; }
.breath { transform-box: fill-box; transform-origin: center bottom; animation: breathe 3.6s ease-in-out 1; }
.tail { transform-box: fill-box; transform-origin: right center; animation: tail-wag 1.4s ease-in-out 2; }
.blink { transform-box: fill-box; transform-origin: center; animation: blink 3.6s linear 1; }
.coin-nudge { transform-box: fill-box; transform-origin: center; animation: coin-nudge 2.8s ease-in-out 1; }
.saving-coin { transform-box: fill-box; transform-origin: center; animation: saving-coin 2.8s ease-in-out 1; }
.used-cell { transform-box: fill-box; transform-origin: center bottom; animation: fill-used 2.8s ease-out 1; }
@keyframes props-in { from {opacity:0;transform:translateY(6px)} to {opacity:1;transform:translateY(0)} }
@keyframes head-nod { 0%,100% {transform:rotate(0deg)} 25% {transform:rotate(3deg)} 58% {transform:rotate(-2deg)} }
@keyframes breathe { 0%,100% {transform:scaleY(1)} 48% {transform:scaleY(1.035)} }
@keyframes tail-wag { 0%,100% {transform:rotate(0deg)} 33% {transform:rotate(9deg)} 67% {transform:rotate(-7deg)} }
@keyframes blink { 0%,16%,22%,70%,76%,100% {transform:scaleY(1)} 19%,73% {transform:scaleY(.08)} }
@keyframes coin-nudge { 0%,100% {transform:translateX(0) rotate(0deg)} 45% {transform:translateX(7px) rotate(14deg)} }
@keyframes saving-coin { 0%,100% {transform:translateY(0)} 40% {transform:translateY(-8px)} }
@keyframes fill-used { 0%,12% {transform:scaleY(.08)} 62%,100% {transform:scaleY(1)} }
@media (prefers-reduced-motion: reduce) { .head,.breath,.tail,.blink,.coin-nudge,.saving-coin,.used-cell,.lesson-props {animation:none !important;} }
</style>'''
for name,scene in scenes.items():
 root=ET.fromstring('<g>'+scene+'</g>')
 props=ET.Element('g',{'class':'lesson-props'})
 for node in list(root)[1:]:
  root.remove(node)
  props.append(node)
 root.append(props)
 scene=ET.tostring(root,encoding='unicode')
 svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><title>{escape(name.replace("-"," "))}</title>{MOTION}{scene}</svg>'
 (R/(name+'.svg')).write_text(svg)
 (R/(name+'-still.svg')).write_text(svg.replace(MOTION,''))
print('Drew',len(scenes),'original flat SVG illustrations')
