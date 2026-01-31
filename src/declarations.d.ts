// CSSを文字列としてインポートする場合
declare module '*?raw' {
  const content: string;
  export default content;
}

// CSSをCSSStyleSheetオブジェクトとして扱う場合（Viteの?inline等）
declare module '*.css?inline' {
  const content: string;
  export default content;
}

// CommandEvent の型を定義
interface CommandEvent extends Event {
  readonly command: string;
  readonly source: HTMLElement;
}

// addEventListener で 'command' を認識できるように拡張
interface HTMLElementEventMap {
  'command': CommandEvent;
}