/*
 * Fuzzy product search for the order page (fer_comanda2).
 *
 * Every word of the query must match some word of the product name or of its
 * provider name. A query word matches a word when it is a prefix of it or is
 * within a small edit distance (typos, swapped
 * letters) of the word or of its start. Numbers must match a whole number
 * exactly: "250" finds "250 ml" but not "2500 g". Accents and case are ignored,
 * and numbers are split from units, so "kombucha 250" finds
 * "Kmobutcha eco 250ml".
 *
 * Products that do not match are hidden (their inputs stay in the form, so
 * quantities already typed are still sent), providers left with no match are
 * hidden, and the rest are shown expanded with their match count.
 */
class ProductSearch {
    constructor(options) {
        this.input = $(options.input);
        this.status = $(options.status);
        this.accordion = $(options.accordion);
        this.groups = [];
    }

    init() {
        this.accordion.children(".ui-accordion-header").each((_, header) => {
            const headerEl = $(header);
            const panel = headerEl.next(".ui-accordion-content");
            const providerWords = ProductSearch.words(headerEl.text());
            const products = panel.find(".product").get().map((el) => ({
                el: $(el),
                visible: true,
                words: ProductSearch.words($(el).find(".prod").text()),
            }));
            const count = $("<span>", { class: "search-count" }).appendTo(headerEl);
            this.groups.push({ header: headerEl, panel, providerWords, products, count });
        });

        let timer = null;
        this.input.on("input", () => {
            clearTimeout(timer);
            timer = setTimeout(() => this.run(), 120);
        });
        this.input.on("keydown", (ev) => {
            if (ev.key === "Enter") ev.preventDefault(); // do not submit the order
            if (ev.key === "Escape") {
                this.input.val("");
                this.run();
            }
        });
        $(".search-clear").on("click", () => {
            this.input.val("").focus();
            this.run();
        });
    }

    run() {
        const query = ProductSearch.words(this.input.val());
        if (query.length === 0) return this.reset();

        let total = 0;
        let providers = 0;
        this.groups.forEach((group) => {
            let shown = 0;
            group.products.forEach((product) => {
                product.visible = ProductSearch.matches(query, product.words, group.providerWords);
                if (product.visible) shown++;
            });
            this.restripe(group);
            group.header.toggle(shown > 0);
            group.panel.toggle(shown > 0);
            group.count.text(shown > 0 ? ` (${shown})` : "");
            total += shown;
            if (shown > 0) providers++;
        });
        this.accordion.addClass("searching");
        this.status.text(
            total === 0
                ? "Cap producte trobat"
                : `${total} producte${total === 1 ? "" : "s"} a ${providers} proveïdor${providers === 1 ? "" : "s"}`
        );
    }

    reset() {
        const active = this.accordion.accordion("option", "active");
        this.groups.forEach((group, index) => {
            group.products.forEach((product) => (product.visible = true));
            this.restripe(group);
            group.header.show();
            group.panel.toggle(index === active);
            group.count.text("");
        });
        this.accordion.removeClass("searching");
        this.status.text("");
    }

    // Show the visible rows and keep their alternating colours right.
    restripe(group) {
        let i = 0;
        group.products.forEach((product) => {
            const el = product.el[0];
            el.style.display = product.visible ? "" : "none";
            if (!product.visible) return;
            el.classList.toggle("parell", i % 2 === 1);
            el.classList.toggle("senar", i % 2 === 0);
            i++;
        });
    }

    // "Kombutxa ECO 250ml" -> ["kombutxa", "eco", "250", "ml"]
    static words(text) {
        return text
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/(\d)([a-z])/g, "$1 $2")
            .replace(/([a-z])(\d)/g, "$1 $2")
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length > 0);
    }

    static matches(query, productWords, providerWords) {
        return query.every(
            (q) =>
                productWords.some((w) => ProductSearch.wordMatches(q, w)) ||
                providerWords.some((w) => ProductSearch.wordMatches(q, w))
        );
    }

    static wordMatches(q, w) {
        if (/^\d+$/.test(q)) return w === q;
        if (w.startsWith(q)) return true;
        const allowed = q.length <= 3 ? 0 : q.length <= 5 ? 1 : 2;
        if (allowed === 0) return false;
        if (Math.abs(w.length - q.length) <= allowed && ProductSearch.distance(q, w) <= allowed)
            return true;
        // the user may still be typing: compare with the start of the word
        return w.length > q.length && ProductSearch.distance(q, w.slice(0, q.length)) <= allowed;
    }

    // Optimal string alignment distance: Levenshtein plus adjacent swaps.
    static distance(a, b) {
        const d = [];
        for (let i = 0; i <= a.length; i++) d.push([i]);
        for (let j = 1; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
                    d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
        return d[a.length][b.length];
    }
}
