import { User, Message, Conversation } from './Models';
class ListData<T> implements IDataSource {
  protected items: T[] = [];
  protected listeners: DataChangeListener[] = [];
  totalCount(): number { return this.items.length; }
  getData(index: number): T { return this.items[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { if (!this.listeners.includes(listener)) { this.listeners.push(listener); } }
  unregisterDataChangeListener(listener: DataChangeListener): void { this.listeners = this.listeners.filter((saved: DataChangeListener) => saved !== listener); }
  protected notifyAdded(index: number): void { this.listeners.forEach((listener: DataChangeListener) => { listener.onDataAdd(index); }); }
  protected notifyChanged(index: number): void { this.listeners.forEach((listener: DataChangeListener) => { listener.onDataChange(index); }); }
  update(items: T[]): void { this.items = items.slice(); this.listeners.forEach((listener: DataChangeListener) => { listener.onDataReloaded(); }); }
}
export class MessageData extends ListData<Message> {
  update(items: Message[]): void {
    const previous = this.items;
    if (!previous.length || !items.length) { super.update(items); return; }
    const start = items.findIndex((item: Message) => item.id === previous[0].id);
    if (start < 0 || items.length < previous.length || !previous.every((item: Message, index: number) => items[index + start]?.id === item.id)) { super.update(items); return; }
    this.items = previous.slice();
    for (let index = start - 1; index >= 0; index--) { this.items.unshift(items[index]); this.added(0); }
    for (let index = start + previous.length; index < items.length; index++) { this.items.push(items[index]); this.added(index); }
    previous.forEach((item: Message, index: number) => { if (item !== items[start + index]) { this.items[start + index] = items[start + index]; this.changed(start + index); } });
  }
  private added(index: number): void { this.notifyAdded(index); }
  private changed(index: number): void { this.notifyChanged(index); }
}
export interface FriendRow { key: string; letter: string; user: User | null; }
export class FriendsData extends ListData<FriendRow> {}
export class ConversationData extends ListData<Conversation> {}
