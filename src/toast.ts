import styles from './assets/toast.css?inline'
type ToastType = 'success' | 'error' | 'info';

export class MyToastProvider extends HTMLElement {
    private popoverContainer: HTMLDivElement;

    constructor() {
        super();
        this.attachShadow({ mode: 'open' });

        const style = document.createElement('style');
        style.textContent = styles

        // 唯一のPopover要素（これがトップレイヤーに常駐する）
        this.popoverContainer = document.createElement('div');
        this.popoverContainer.setAttribute('popover', 'manual');
        this.popoverContainer.className = 'popover-root';

        this.shadowRoot?.append(style, this.popoverContainer);
    }
    // 最初のプッシュ時にPopoverを開く
    connectedCallback() {
        this.popoverContainer.showPopover();
    }
    public push(message: string, type: ToastType = 'info', duration: number = 3000) {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;

        this.popoverContainer.appendChild(toast);

        // 次のフレームでクラスを付与してアニメーションさせる
        requestAnimationFrame(() => {
            toast.classList.add('visible');
        });

        // 自動消去
        setTimeout(() => {
            toast.classList.remove('visible');
            // フェードアウト後にDOMから削除
            toast.addEventListener('transitionend', () => {
                toast.remove();
            }, { once: true });
        }, duration);
    }
}

customElements.define('my-toast-provider', MyToastProvider);