import { Paper } from '../model/PaperTheme';
import { ChatCalendar, CalendarCell, CalendarWeek, calendarGrid, CALENDAR_COLORS, EMPTY_CALENDAR } from '../model/CalendarData';
@Component
export struct ChatCalendarPanel {
  @Prop @Watch('sync') data: ChatCalendar = EMPTY_CALENDAR;
  @State range: string = 'quarter';
  @State weeks: CalendarWeek[] = [];
  @State selectedDate: string = '';
  @State total: number = 0;
  @State activeDays: number = 0;
  @State chartWidth: number = 300;
  private scroller: Scroller = new Scroller();
  private rangeTimer: number = -1;
  aboutToAppear(): void { this.sync(); }
  aboutToDisappear(): void { if (this.rangeTimer >= 0) { clearTimeout(this.rangeTimer); this.rangeTimer = -1; } }
  private sync(): void {
    this.selectedDate = '';
    if (this.data.scope === 'unavailable') { return; }
    const weeks = calendarGrid(this.data, this.range); let total = 0, active = 0;
    weeks.forEach((week: CalendarWeek) => { week.days.forEach((day: CalendarCell) => {
      if (!day.disabled) { total += day.count; if (day.count) { active++; } }
    }); });
    this.weeks = weeks; this.total = total; this.activeDays = active;
  }
  private cellSize(): number { return this.range === 'year' ? 15 : Math.max(10, (this.chartWidth - 21 - 48) / 13); }
  private chooseRange(range: string): void {
    this.range = range; this.sync();
    if (this.rangeTimer >= 0) { clearTimeout(this.rangeTimer); this.rangeTimer = -1; }
    if (range === 'year') { this.rangeTimer = setTimeout(() => { this.rangeTimer = -1; this.scroller.scrollEdge(Edge.End); }, 50); } else { this.scroller.scrollTo({xOffset:0,yOffset:0}); }
  }
  private verb(): string { return this.data.scope === 'self' ? '发送' : '共同聊了'; }
  private dayDetail(day: CalendarCell): string {
    const date = Number(day.date.slice(5,7)) + '月' + Number(day.date.slice(8)) + '日' + (day.today ? ' · 今天' : '');
    return date + '　' + this.verb() + ' ' + day.count.toLocaleString() + ' 条消息';
  }
  @Builder
  square(day: CalendarCell) {
    Button({ type: ButtonType.Normal }) { Row() {} }.width(this.cellSize()).height(this.cellSize()).padding(0).borderRadius(4)
      .backgroundColor(day.disabled ? '#F8F7FA' : CALENDAR_COLORS[day.level]).opacity(day.disabled ? 0.48 : 1)
      .border({width:day.date === this.selectedDate ? 1.5 : day.today ? 1 : 0.5,color:day.date === this.selectedDate ? '#9278BD' : day.today ? '#BCACD3' : '#F0ECF6'})
      .enabled(!day.disabled).stateEffect(false).accessibilityText(this.dayDetail(day))
      .onClick(() => { this.selectedDate = this.selectedDate === day.date ? '' : day.date; })
      .bindPopup(this.selectedDate === day.date, {
        message: this.dayDetail(day),
        placement: Placement.Top,
        targetSpace: 4,
        mask: false,
        autoCancel: true,
        popupColor: Paper.ink,
        backgroundBlurStyle: BlurStyle.NONE,
        messageOptions: { textColor: Color.White, font: { size: 11 } },
        onStateChange: (event) => {
          if (!event.isVisible && this.selectedDate === day.date) { this.selectedDate = ''; }
        }
      })
  }
  build() {
    Column() {
      if (this.data.scope === 'unavailable') {
        Text('把相遇，慢慢聊成日常').fontSize(17).fontColor(Paper.ink).width('100%').margin({bottom:10})
        Text('成为好友后，这里会记录你们一起聊天的日子。').fontSize(12).lineHeight(22).fontColor(Paper.muted).width('100%')
      } else {
        Row() {
          Text(this.data.scope === 'self' ? '聊天足迹' : '我们的聊天').fontSize(17).fontWeight(FontWeight.Medium).fontColor(Paper.ink).layoutWeight(1)
          Row({space:9}) {
            ForEach(['quarter','year'], (range: string) => {
              Button(range === 'quarter' ? '近三个月' : '全年').height(44).padding({left:1,right:1}).fontSize(11).borderRadius(0).fontColor(this.range === range ? Paper.purple : Paper.muted).backgroundColor(Color.Transparent).border({width:{bottom:this.range === range ? 1 : 0},color:Paper.purple}).accessibilityText((range === 'quarter' ? '近三个月' : '全年') + (this.range === range ? '，已选择' : '')).onClick(() => { this.chooseRange(range); })
            })
          }
        }.width('100%').margin({bottom:8})
        Row({space:7}) { Text(this.total.toLocaleString()).fontSize(16).fontWeight(FontWeight.Medium).fontColor(Paper.ink); Text('条消息  ·  聊过 ' + this.activeDays + ' 天').fontSize(11).fontColor(Paper.muted) }.width('100%').alignItems(VerticalAlign.Bottom).margin({bottom:14})
        Row({space:8}) {
          Column({space:4}) {
            Blank().height(18)
            ForEach([0,1,2,3,4,5,6], (index: number) => { Text(index === 1 ? '一' : index === 3 ? '三' : index === 5 ? '五' : '').fontSize(10).fontColor(Paper.muted).height(this.cellSize()).width(13) })
          }
          Scroll(this.scroller) {
            Row({space:4}) {
              ForEach(this.weeks, (week: CalendarWeek) => {
                Column({space:4}) {
                  Text(week.month).fontSize(10).fontColor(Paper.muted).height(18).width(32).maxLines(1).textOverflow({overflow:TextOverflow.Clip})
                  ForEach(week.days, (day: CalendarCell) => { this.square(day) }, (day: CalendarCell) => day.date)
                }.width(this.cellSize()).alignItems(HorizontalAlign.Start)
              }, (week: CalendarWeek) => week.key + '|' + week.month + '|' + week.days.map((day: CalendarCell) =>
                `${day.count}:${day.disabled}:${day.today}`).join(','))
            }.padding({top:2,bottom:2})
          }.layoutWeight(1).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
            .onScrollStart(() => { this.selectedDate = ''; })
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).onAreaChange((_old: Area, area: Area) => { const width = Number(area.width); if (width > 0 && Math.abs(width-this.chartWidth) > 1) { this.chartWidth=width; } })
  }
}
