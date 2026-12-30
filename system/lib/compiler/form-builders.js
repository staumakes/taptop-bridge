// Native Taptop Form widget tags for the form-* IR nodes the normalizer marks.
// Tag shapes (types, aliases, can/prevent, attr, data bindings, option
// repeaters) follow a Clipboard export of working native forms
// (2026-11-02); see system/lib/form-normalizer.js for the source mapping.

const FIELD_ALIASES = {
  tt_form_input: 'Input Group', tt_form_textarea: 'Textarea Group', tt_form_select: 'Select Group',
  tt_form_radio_group: 'Radio Group', tt_form_checkbox_group: 'Checkbox Group'
};
const FIELD_ATTRIBUTE = { tt_form_textarea: 'textarea', tt_form_select: 'select', tt_form_radio_group: 'radio_group', tt_form_checkbox_group: 'checkbox_group' };
const FIELD_CAN = {
  tt_form_input: ['INSERT', 'SET_ERROR_STATE', 'SELECT'], tt_form_textarea: ['INSERT', 'SET_ERROR_STATE', 'SELECT'], tt_form_select: ['INSERT', 'SELECT'],
  tt_form_radio_group: ['SELECT', 'INSERT'], tt_form_checkbox_group: ['SET_ERROR_STATE', 'SELECT', 'INSERT']
};
const PART_PREVENT = ['MOVE', 'DELETE', 'COPY'];
const PLACEHOLDER_CAN = ['SELECT', 'SET_PLACEHOLDER_STATE', 'SET_ATTR_PLACEHOLDER', 'SET_PLACEHOLDER_COLOR'];

function formError(message) {
  const error = new Error(`INVALID_FORM_IR: ${message}`);
  error.code = 'INVALID_FORM_IR';
  return error;
}

function fieldSettings(spec) {
  const common = { name: spec.name, required: Boolean(spec.required), dictionary_id: 0, alias: '' };
  if (spec.widget === 'tt_form_input') return { type_id: spec.type_id, type_code: spec.type_code, ...common, maxlength: spec.maxlength || 256, validator: spec.validator || '' };
  if (spec.widget === 'tt_form_textarea') return { name: spec.name, type_id: 2, type_field: 'textarea', required: Boolean(spec.required), dictionary_id: 0, alias: '' };
  if (spec.widget === 'tt_form_select') return { name: spec.name, type_id: 3, required: Boolean(spec.required), selected: spec.selected || 0, dictionary_id: 0, alias: '' };
  return { name: spec.name, type_id: spec.type_id, required: Boolean(spec.required), dictionary_id: 0, alias: '' };
}

function createFormBuilder({ makeTag, tags, ir, buildNode, dataCollection }) {
  const fields = [];
  const field = () => fields[fields.length - 1];
  const isRadio = () => field()?.widget === 'tt_form_radio_group';
  const childrenOf = (node, parent) => { for (const childKey of node.children) buildNode(childKey, parent); };
  const place = (id, values) => Object.assign(tags[id], values);
  const strip = (id, ...names) => { for (const name of names) delete tags[id][name]; };

  function repeater(itemId, json, key, values) {
    const sourceId = `$mc_${itemId}`;
    dataCollection.map[sourceId] = { json, data: { [key]: values } };
    return { each: { type: 'SUBSCRIBE', source: 's3', sourceId, path: [key] } };
  }

  function build(node, parent, bemClasses) {
    const name = node.classes[node.classes.length - 1];
    switch (node.kind) {
      case 'form': {
        const spec = node.form || {};
        const id = makeTag({ widgetName: 'tt_form', type: 'tt_form', className: 'form', bemClasses, name: spec.name || name, parent, extra: {
          widgetSettings: { screen: { mode: 'main', anketa_id: 0, name: spec.name || 'Заявка с сайта', initial_state: '', nativeStyle: false, disabledNativeStyleSelect: true } },
          can: ['SELECT', 'SET_SUCCESS_STATE', 'SET_ERROR_STATE'], prevent: ['CHILDREN_MOVE_OUT']
        } });
        strip(id, 'alias');
        const kinds = node.children.map(key => ir.nodes[key].kind);
        if (kinds.join() !== 'form-state,form-success,form-failure') throw formError(`form ${node.key} needs Default, Success and Error states in that order, got ${kinds.join(', ')}`);
        childrenOf(node, id);
        return id;
      }
      case 'form-state': {
        const id = makeTag({ tagName: 'form', alias: 'Default State', className: 'form__state-default', bemClasses, parent, extra: {
          can: ['INSERT', 'INSERT_FORM_INPUTS', 'SELECT'], prevent: ['DELETE', 'MOVE', 'COPY'], attr: { action: '#' }
        } });
        childrenOf(node, id);
        return id;
      }
      case 'form-success':
      case 'form-failure': {
        const success = node.kind === 'form-success';
        const id = makeTag({ tagName: 'div', alias: success ? 'Success State' : 'Error State', className: success ? 'form__state-success' : 'form__state-error', bemClasses, parent, extra: {
          can: ['INSERT', 'SELECT'], prevent: ['DELETE', 'COPY', 'MOVE']
        } });
        childrenOf(node, id);
        return id;
      }
      case 'form-field': {
        const spec = node.form;
        if (!spec || !FIELD_ALIASES[spec.widget]) throw formError(`field ${node.key} has no valid data-taptop-form`);
        const id = makeTag({ widgetName: spec.widget, type: spec.widget, alias: FIELD_ALIASES[spec.widget], className: 'form__field', bemClasses, name, parent, extra: {
          widgetSettings: { screen: fieldSettings(spec) }, can: FIELD_CAN[spec.widget], prevent: ['CHILDREN_MOVE_OUT'],
          attr: { 'data-type-field': FIELD_ATTRIBUTE[spec.widget] || spec.type_code }, pseudo: { 0: 'error' }
        } });
        fields.push(spec);
        try { childrenOf(node, id); } finally { fields.pop(); }
        return id;
      }
      case 'form-label':
        return makeTag({ tagName: 'div', alias: 'Field Label', className: 'text-subtitle', bemClasses, parent, extra: {
          can: ['SELECT', 'SET_TEXT'], prevent: ['PARENT_MOVE_OUT'], data: { text: { type: 'HTML', value: node.html || '' } }, dataSource: 'from_parent'
        } });
      case 'form-error':
        return makeTag({ tagName: 'div', alias: 'Error Message', className: 'form__field-error', bemClasses, parent, extra: {
          can: ['SELECT'], prevent: ['DELETE', 'COPY', 'PARENT_MOVE_OUT'], data: { text: { type: 'HTML', value: node.html || '' } }, dataSource: 'from_parent'
        } });
      case 'form-input':
      case 'form-textarea': {
        const input = node.kind === 'form-input';
        const placeholder = node.attributes.placeholder || '';
        const spec = field() || {};
        const attr = {};
        if (input && spec.htmlType) attr.type = spec.htmlType;
        if (input && spec.mask) attr['data-do-mask'] = spec.mask;
        return makeTag({ tagName: input ? 'input' : 'textarea', alias: input ? 'Input' : 'Textarea', className: input ? 'form__input' : 'form__textarea', bemClasses, parent, extra: {
          selectorData: { 0: { stateCss: ['placeholder'] } }, can: PLACEHOLDER_CAN, prevent: ['PARENT_MOVE_OUT', 'DELETE', 'COPY'],
          ...(Object.keys(attr).length ? { attr } : {}),
          ...(placeholder ? { data: { placeholder: { type: 'STRING', value: placeholder } } } : {}), dataSource: 'from_parent'
        } });
      }
      case 'form-select': {
        const spec = field() || {};
        const id = makeTag({ tagName: 'select', alias: 'Select', className: 'form__select', bemClasses, parent, extra: {
          can: ['SELECT', 'SET_OPTION_TAG_COLOR'], prevent: ['DELETE', 'COPY', 'PARENT_MOVE_OUT']
        } });
        const option = makeTag({ tagName: 'option', alias: 'item', className: 'form__select-item', parent: id });
        strip(option, 'can');
        place(option, {
          data: { text: { type: 'SUBSCRIBE', source: 'context', sourceId: option, path: ['option'] } }, dataSource: 'from_parent',
          fn: repeater(option, { options: { type: 'meta', name: 'Варианты', value: { option: { type: 'text', name: 'Вариант' } }, defaults: [{ option: 'Вариант 1' }, { option: 'Вариант 2' }, { option: 'Вариант 3' }] } },
            'options', (spec.options || []).map(value => ({ option: value })))
        });
        return id;
      }
      case 'form-options': {
        const id = makeTag({ tagName: 'div', alias: isRadio() ? 'Radio list' : 'Checkbox List', className: 'form__widget-group', bemClasses, parent, extra: {
          can: ['SELECT', 'INSERT'], prevent: ['DELETE', 'COPY', 'PARENT_MOVE_OUT']
        } });
        childrenOf(node, id);
        return id;
      }
      case 'form-option': {
        const radio = isRadio();
        const id = makeTag({ tagName: 'label', alias: radio ? 'Radio Item' : 'Checkbox Item', className: 'form__widget-item', bemClasses, parent, extra: {
          selectorData: { 0: { stateCss: ['checked'] } }, can: ['SELECT', 'SET_CHECKED_STATE'], prevent: PART_PREVENT, dataSource: 'from_parent'
        } });
        place(id, { fn: repeater(id, { variants: { name: 'Варианты', type: 'meta', value: { value: { type: radio ? 'HTML' : 'text', name: 'Значение' } }, defaults: [{ value: 'Вариант 1' }] } },
          'variants', (field()?.options || []).map(value => ({ value }))) });
        // The native item always holds the input, its drawn mark and the label text, in that order.
        const order = ['form-check', 'form-check-mark', 'form-option-text'];
        const parts = order.map(kind => node.children.find(key => ir.nodes[key].kind === kind));
        if (parts.some(key => !key)) throw formError(`option ${node.key} needs an input, a mark and a text`);
        const context = { item: id, radio };
        itemContext.push(context);
        try {
          for (const key of parts) buildNode(key, id);
          for (const key of node.children) if (!parts.includes(key)) buildNode(key, id);
        } finally { itemContext.pop(); }
        return id;
      }
      case 'form-check': {
        const { item, radio } = itemContext[itemContext.length - 1];
        const id = makeTag({ tagName: 'input', alias: radio ? 'Radio Standard' : 'Checkbox Standard', className: radio ? 'form__radio' : 'form__checkbox', bemClasses, parent, extra: {
          can: radio ? ['SET_ATTR_VALUE', 'SELECT'] : ['SELECT', 'SET_ATTR_VALUE', 'SET_VALUE'], prevent: PART_PREVENT,
          data: { value: { type: 'SUBSCRIBE', source: 'context', sourceId: item, path: ['value'] } }, dataSource: 'from_parent', fn: { 'strip-attr': 'value' }
        } });
        place(id, { attr: { type: radio ? 'radio' : 'checkbox', name: `${radio ? 'radio' : 'checkbox'}-${id}`, readOnly: '' } });
        return id;
      }
      case 'form-check-mark': {
        const { radio } = itemContext[itemContext.length - 1];
        return makeTag({ tagName: 'span', alias: radio ? 'Radio Styled' : 'Checkbox Styled', className: radio ? 'form__radio-styled' : 'form__checkbox-styled', bemClasses, parent, extra: {
          can: ['SELECT'], prevent: PART_PREVENT
        } });
      }
      case 'form-option-text': {
        const { item, radio } = itemContext[itemContext.length - 1];
        return makeTag({ tagName: 'span', alias: radio ? 'Radio Label' : 'Checkbox Label', className: 'form__label-text', bemClasses, parent, extra: {
          can: ['SET_TEXT', 'SELECT'], prevent: PART_PREVENT, data: { text: { type: 'SUBSCRIBE', source: 'context', sourceId: item, path: ['value'] } }, dataSource: 'from_parent'
        } });
      }
      case 'form-submit': {
        const id = makeTag({ tagName: 'button', alias: 'Button', className: 'submit_button', bemClasses, name: 'Кнопка', parent, extra: {
          type: 'link_universal_button', can: ['SELECT', 'INSERT'], prevent: ['PARENT_MOVE_OUT'], attr: { type: 'submit' }
        } });
        if (!node.children.length) {
          makeTag({ tagName: 'span', alias: 'Text', className: 'text-button', parent: id, text: node.text || '', extra: { dataSource: 'from_parent' } });
        } else {
          childrenOf(node, id);
        }
        return id;
      }
      case 'form-submit-text':
        return makeTag({ tagName: 'span', alias: 'Text', className: 'text-button', bemClasses, parent, text: node.html || '', extra: { dataSource: 'from_parent' } });
      default:
        throw formError(`unknown form part ${node.kind}`);
    }
  }
  const itemContext = [];
  return { build };
}

module.exports = { createFormBuilder };
