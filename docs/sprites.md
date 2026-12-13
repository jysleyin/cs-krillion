# Bug sprites

8×8 grids. `#` = main color, `o` = accent, `x` = third color, `.` = empty.
Render each filled cell as a 1×1 `<rect>` in an SVG with `viewBox="0 0 8 8"` and `shape-rendering="crispEdges"`.

| Tier | Bug | `#` | `o` | `x` | Label color |
| --- | --- | --- | --- | --- | --- |
| Student | Ant | #E07A3F | #F2B48A | none | #F2B48A |
| Too Clever | Caterpillar | #8BD450 | #D9F99D | none | #B5E48C |
| Intern | Beetle | #7C9CFF | #C7D2FE | none | #A5B8FF |
| Junior | Ladybug | #F0524D | #2B0A0A | #FBCFCF | #F78A86 |
| Senior | Bee | #FCD34D | #DBEAFE | #3A2A05 | #FCD34D |
| Edge Case | Butterfly | #FF7A59 | #FFD3C4 | #E8ECF8 | #FF7A59 |

```
Ant          Caterpillar  Beetle       Ladybug      Bee          Butterfly
o.......     ........     .o....o.     ...xx...     .oo..oo.     .x....x.
.o......     ......o.     ..o##o..     ..####..     oooooooo     ##x..x##
.##..##.     .....##.     ..####..     .#o##o#.     ..####..     #o#xx#o#
###o####     ..##.###     o##oo##o     ########     .#x#x#x.     #ooxxoo#
.##..###     .#######     .##oo##.     #o####o#     ##x#x#x#     .##xx##.
.o.o.o..     ########     o######o     ########     .#x#x#x.     #o#xx#o#
o..o..o.     o.o.o.o.     .######.     .#o##o#.     ..####..     ##.xx.##
........     ........     ..####..     ..####..     ........     ...xx...
```
