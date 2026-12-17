import { ThemeEvents, QuantityBreaksUpdatedEvent } from '@theme/events';

/**
 * Packs de 2 et 3 rotules. Le prix réel vient des remises automatiques Shopify « 2e rotule à
 * 14 € », « 2e rotule à 14 € (simplifiée) », « Pack de 3 rotules » et « Pack de 3 rotules
 * (mixte) » : ce fichier ne fait que l'afficher. Changer l'un oblige à changer l'autre.
 */

/** Remise en centimes, selon la taille du pack puis le nombre de versions simplifiées */
const DISCOUNTS = {
  2: [200, 400, 400],
  3: [300, 500, 400, 400],
};

/** Les « Fin de bobines », déjà à 13 €, sont exclues de l'offre */
export const isInOffer = (sku) => /^ROT-4L-(?!FIN)/.test(sku || '');

const sum = (variants) => variants.reduce((total, variant) => total + variant.price, 0);

/** Prix de 2 ou 3 rotules ({ sku, price }) une fois la remise appliquée */
export function packPrice(variants) {
  const simplified = variants.filter((variant) => variant.sku.endsWith('-S')).length;
  return sum(variants) - (DISCOUNTS[variants.length]?.[simplified] || 0);
}

export const formatPrice = (cents) =>
  (cents / 100).toLocaleString('fr-FR', {
    style: 'currency',
    currency: Theme.currency,
    trailingZeroDisplay: 'stripIfInteger',
  });

/** Une liste déroulante par option (couleur, version), réglées sur la variante donnée */
export function buildOptionSelects(container, optionNames, variants, current) {
  container.replaceChildren(
    ...optionNames.flatMap((optionName, index) => {
      const values = [...new Set(variants.map((variant) => variant.options[index]))];
      if (values.length < 2) return [];
      const label = document.createElement('label');
      const name = document.createElement('span');
      const select = document.createElement('select');
      name.textContent = optionName;
      select.dataset.index = index;
      values.forEach((value) => select.add(new Option(value, value)));
      select.value = current.options[index];
      label.append(name, select);
      return [label];
    }),
  );
}

export function readOptionSelects(container, variants, current) {
  const wanted = [...current.options];
  container.querySelectorAll('select').forEach((select) => {
    wanted[select.dataset.index] = select.value;
  });
  return variants.find((variant) => variant.options.every((value, i) => value === wanted[i]));
}

/**
 * Choix « 1 rotule / pack de 2 / pack de 3 » de la fiche produit. Il expose la même interface
 * que quantity-breaks.js, pour que product-form.js calcule le prix et ajoute les variantes.
 */
class RotulePack extends HTMLElement {
  connectedCallback() {
    const data = JSON.parse(this.querySelector('script[type="application/json"]').textContent);
    this.variants = data.variants;
    this.optionNames = data.options;
    this.offerVariants = this.variants.filter((variant) => isInOffer(variant.sku) && variant.available);
    // Les rotules 2 et 3 : chacune a ses listes couleur / version
    this.extras = [...this.querySelectorAll('[data-ref="rotule-pack-extra"]')].map((element) => ({
      element,
      selects: element.querySelector('[data-ref="rotule-pack-options"]'),
      base: null,
      touched: false,
    }));

    this.variantUpdatedHandler = () => this.#refresh();
    document.addEventListener(ThemeEvents.variantUpdated, this.variantUpdatedHandler);
    this.addEventListener('change', (event) => {
      const extra = this.extras.find(({ element }) => element.contains(event.target));
      if (extra) extra.touched = true;
      this.#refresh();
    });
    this.#refresh();
  }

  disconnectedCallback() {
    document.removeEventListener(ThemeEvents.variantUpdated, this.variantUpdatedHandler);
  }

  #first() {
    const id = this.closest('form').querySelector('input[name="id"]').value;
    return this.variants.find((variant) => String(variant.id) === String(id)) || this.variants[0];
  }

  #size() {
    return Number(this.querySelector('input[type="radio"]:checked').value);
  }

  /** Les variantes d'un pack de la taille donnée */
  #pack(size) {
    const first = this.#first();
    const extras = this.extras
      .slice(0, size - 1)
      .map(({ selects, base }) => (base && readOptionSelects(selects, this.offerVariants, base)) || first);
    return [first, ...extras];
  }

  #refresh() {
    const first = this.#first();
    const inOffer = isInOffer(first.sku) && first.available;
    this.hidden = !inOffer;
    if (!inOffer) this.querySelector('input[value="1"]').checked = true;

    const size = this.#size();
    this.extras.forEach((extra, index) => {
      // Une rotule suit la première tant que le client ne l'a pas changée
      if (inOffer && !extra.touched) {
        extra.base = first;
        buildOptionSelects(extra.selects, this.optionNames, this.offerVariants, first);
      }
      extra.element.hidden = size < index + 2;
    });

    if (inOffer) {
      this.querySelectorAll('[data-pack-size]').forEach((choice) => {
        const pack = this.#pack(Number(choice.dataset.packSize));
        choice.querySelector('[data-ref="rotule-pack-price"]').textContent = formatPrice(packPrice(pack));
        const compare = choice.querySelector('[data-ref="rotule-pack-compare"]');
        if (compare) compare.textContent = formatPrice(sum(pack));
      });
    }
    this.dispatchEvent(new QuantityBreaksUpdatedEvent());
  }

  // Interface attendue par product-form.js
  isVariantSelectorActivated() {
    return true;
  }

  getSelectedQuantity() {
    return { dataset: { quantity: this.#size() } };
  }

  getSelectedItems() {
    return this.#pack(this.#size()).map((variant) => ({ id: variant.id, quantity: 1 }));
  }

  getPrices() {
    const pack = this.#pack(this.#size());
    return { price: packPrice(pack), compareAtPrice: sum(pack) };
  }

  getDiscount() {
    return { type: 'value', value: 0, percentage: 0 };
  }
}

if (!customElements.get('rotule-pack')) {
  customElements.define('rotule-pack', RotulePack);
}
