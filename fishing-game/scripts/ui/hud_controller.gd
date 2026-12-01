class_name HudController
extends Control

const INK: Color = Color("#153f48")
const MUTED: Color = Color("#43696b")
const CREAM: Color = Color("#fff9e9")
const MOBILE_HUD_SCALE: float = 1.2
const NET_RANKS: Array[String] = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"]
const MARKS: Texture2D = preload("res://assets/art/harbor_controls.svg")

signal net_selected(id: String, shape: String)
signal basket_toggled
signal sell_requested(fish_id: String)
signal supply_requested
signal menu_requested(action: String)
signal setting_changed(key: String, value: Variant)

var catalog: GameCatalog
var mobile: bool = false
var basket_open: bool = false
var wallet_label: Label
var ammo_label: Label
var basket_button: Button
var sound_button: Button
var net_picker: Control
var net_trigger: Button
var net_icon: TextureRect
var net_title: Label
var net_price: Label
var shape_icon: TextureRect
var shape_buttons: Dictionary[String, Button] = {}
var selected_id: String
var selected_shape: String = NetDefinition.ROUND
var net_buttons: Dictionary[String, Button] = {}
var net_checks: Dictionary[String, Label] = {}
var basket_layer: Control
var basket_rows: VBoxContainer
var basket_record: Label
var sell_all: Button
var menu_layer: Control
var menu_panel: Panel
var menu_icon: TextureRect
var menu_title: Label
var supply_rewards: Control
var claim_button: Button
var menu_message: Label
var menu_buttons: HBoxContainer
var settings_box: VBoxContainer
var warning_label: Label
var toast_label: Label
var orientation_layer: Control
var volume_slider: HSlider
var music_check: CheckButton
var sound_check: CheckButton
var flash_check: CheckButton
var quality_check: CheckButton
var shown_wallet: float = 50000
var target_wallet: int = 50000
var toast_time: float = 0
var wallet_initialized: bool = false
var shown_ammo: int = -1
var current_state: String = ""
var wallet_seconds: float = 0
var wallet_bag: TextureRect
var wallet_pulse: float = 0

func _ready() -> void:
	size = Vector2(1600, 900)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ui_theme: Theme = Theme.new()
	ui_theme.default_font = preload("res://resources/ui_font.tres")
	ui_theme.default_font_size = 22
	ui_theme.set_color("font_color", "Label", INK)
	_button_palette(ui_theme, &"Button", CREAM, Color("bed7c9"), INK)
	_button_palette(ui_theme, &"SeaButton", Color("126e70"), Color("9ed6bd"), Color.WHITE)
	_button_palette(ui_theme, &"CoralButton", Color("a74732"), Color("ffd2a6"), Color.WHITE)
	_button_palette(ui_theme, &"SelectedNet", Color("ffdf9b"), Color("94582c"), INK)
	for state: String in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color"]:
		ui_theme.set_color(state, "CheckButton", INK)
	ui_theme.set_icon("checked", "CheckButton", _mark(5, Rect2(0, 31, 46, 26)))
	ui_theme.set_icon("unchecked", "CheckButton", _mark(5, Rect2(0, 0, 46, 26)))
	var knob: AtlasTexture = _mark(6, Rect2(0, 0, 24, 24))
	ui_theme.set_icon("grabber", "HSlider", knob)
	ui_theme.set_icon("grabber_highlight", "HSlider", knob)
	theme = ui_theme
	_build_hud()
	_build_basket()
	_build_menu()
	warning_label = _label(self, "", Rect2(645, 104, 310, 55), 24, Color("794127"))
	warning_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	warning_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	warning_label.add_theme_stylebox_override("normal", _style(Color("ffe9b7"), Color("f0bd79"), 22))
	warning_label.z_index = 20
	warning_label.hide()
	toast_label = _label(self, "", Rect2(405, 653, 790, 46), 22, INK)
	toast_label.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_label.add_theme_stylebox_override("normal", _style(Color("ecfff2"), Color("97cabc"), 16))
	toast_label.z_index = 25
	toast_label.hide()
	orientation_layer = Control.new()
	add_child(orientation_layer)
	orientation_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	orientation_layer.z_index = 50
	var cover: ColorRect = ColorRect.new()
	cover.color = Color("d9f1e5")
	cover.size = Vector2(1600, 900)
	orientation_layer.add_child(cover)
	var rotate: Label = _label(orientation_layer, "请旋转至横屏", Rect2(300, 320, 1000, 240), 42)
	rotate.set_anchors_preset(Control.PRESET_CENTER)
	rotate.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	orientation_layer.hide()

func fit_screen(screen: Rect2, safe: Rect2) -> void:
	var factor: float = MOBILE_HUD_SCALE * minf(1.0, minf(safe.size.x / 1600, safe.size.y / 900))
	scale = Vector2.ONE * factor
	position = safe.position
	size = safe.size / factor
	# 菜单按钮留在安全区，遮罩则覆盖摄像头和手势边缘。
	for layer: Control in [net_picker, menu_layer, basket_layer, orientation_layer]:
		var backdrop: ColorRect = layer.get_child(0)
		backdrop.position = (screen.position - safe.position) / factor
		backdrop.size = screen.size / factor

func _button_palette(ui_theme: Theme, variant: StringName, fill: Color, rim: Color, ink: Color) -> void:
	if variant != &"Button":
		ui_theme.set_type_variation(variant, &"Button")
	for state: String in ["normal", "hover", "pressed", "hover_pressed", "disabled"]:
		var face: Color = fill
		var edge: Color = rim
		var text_color: Color = ink
		match state:
			"hover":
				face = fill.lightened(0.12)
				edge = Color("43897f") if ink == INK else rim.lightened(0.2)
			"pressed", "hover_pressed": face = fill.darkened(0.09)
			"disabled":
				face = Color("e0e6da")
				edge = Color("ccd7c9")
				text_color = Color("5e706d")
		var style: StyleBoxFlat = _style(face, edge, 14)
		style.content_margin_left = 12
		style.content_margin_right = 12
		style.content_margin_top = 7
		style.content_margin_bottom = 7
		style.border_width_bottom = 3 if state in ["normal", "hover"] else 1
		ui_theme.set_stylebox(state, variant, style)
		var font_key: String = "font_color" if state == "normal" else "font_" + state + "_color"
		ui_theme.set_color(font_key, variant, text_color)

func _mark(index: int, region: Rect2 = Rect2(0, 0, 64, 64)) -> AtlasTexture:
	var mark: AtlasTexture = AtlasTexture.new()
	mark.atlas = MARKS
	mark.region = Rect2(Vector2(index * 64, 0) + region.position, region.size)
	mark.filter_clip = true
	return mark

func _image(parent: Control, texture: Texture2D, rect: Rect2) -> TextureRect:
	var picture: TextureRect = TextureRect.new()
	picture.texture = texture
	picture.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	picture.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	picture.position = rect.position
	picture.size = rect.size
	picture.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(picture)
	return picture

func _style(background: Color, border: Color, radius: int = 16) -> StyleBoxFlat:
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = background
	style.border_color = border
	style.set_border_width_all(2)
	style.shadow_size = 4
	style.shadow_offset = Vector2(0, 3)
	style.shadow_color = Color(0.04, 0.19, 0.21, 0.19)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 16
	style.content_margin_right = 16
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	return style

func _label(parent: Node, value: String, rect: Rect2, font_size: int = 22, color: Color = INK) -> Label:
	var label: Label = Label.new()
	label.text = value
	label.position = rect.position
	label.size = rect.size
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", color)
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(label)
	return label

func _button(parent: Node, value: String, rect: Rect2, action: Callable) -> Button:
	var button: Button = Button.new()
	button.text = value
	button.position = rect.position
	button.size = rect.size
	button.focus_mode = Control.FOCUS_NONE
	button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	button.pressed.connect(action)
	parent.add_child(button)
	return button

func _amount(parent: Control, icon: Texture2D, rect: Rect2, value: String, description: String, font_size: int) -> Label:
	var icon_size: float = minf(rect.size.y, font_size * 1.3)
	_image(parent, icon, Rect2(rect.position + Vector2(0, (rect.size.y - icon_size) * 0.5), Vector2.ONE * icon_size))
	var offset: float = icon_size + 5
	var label: Label = _label(parent, value, Rect2(rect.position + Vector2(offset, 0), rect.size - Vector2(offset, 0)), font_size)
	label.accessibility_name = description
	return label

func _build_hud() -> void:
	var title_plate: Panel = _panel(self, Rect2(24, 18, 272, 68))
	_image(title_plate, _mark(0), Rect2(10, 7, 54, 54))
	_label(title_plate, "潮汐渔场", Rect2(75, 3, 184, 36), 29)
	_label(title_plate, "点水面开炮" if mobile else "← → 转向　Shift 开炮", Rect2(76, 38, 184, 25), 16, MUTED)
	var pause: Button = _button(self, "", Rect2(1258, 24, 52, 48), func() -> void: menu_requested.emit("pause"))
	pause.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	pause.icon = _mark(1)
	pause.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
	pause.tooltip_text = "暂停（Esc）" if not mobile else "暂停"
	pause.accessibility_name = "暂停"
	pause.add_theme_constant_override("icon_max_width", 23)
	sound_button = _button(self, "", Rect2(1318, 24, 52, 48), func() -> void: menu_requested.emit("sound"))
	sound_button.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	sound_button.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sound_button.add_theme_constant_override("icon_max_width", 26)
	var purse: Panel = _panel(self, Rect2(1380, 18, 195, 60))
	purse.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	wallet_bag = _image(purse, preload("res://assets/art/coin_bag.svg"), Rect2(10, 7, 46, 46))
	wallet_bag.pivot_offset = wallet_bag.size * 0.5
	wallet_label = _label(purse, "50,000", Rect2(59, 3, 121, 54), 27, Color("714a24"))
	wallet_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	var supply: Button = _button(self, "补给", Rect2(253, 822, 112, 48) if mobile else Rect2(30, 671, 112, 48), func() -> void: menu_requested.emit("supply"))
	supply.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	supply.icon = _mark(4)
	supply.add_theme_constant_override("icon_max_width", 27)
	basket_button = _button(self, "", Rect2(1436, 822 if mobile else 671, 134, 48), func() -> void: basket_toggled.emit())
	basket_button.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	basket_button.theme_type_variation = &"CoralButton"
	basket_button.icon = preload("res://assets/art/basket.svg")
	basket_button.add_theme_constant_override("icon_max_width", 30)
	_build_net_picker()
	var ammo_plate: Panel = _panel(self, Rect2(718, 846, 164, 42))
	ammo_plate.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	ammo_label = _amount(ammo_plate, _mark(8), Rect2(16, 0, 143, 42), "", "剩余弹药", 20)

func _build_net_picker() -> void:
	var card_size: Vector2 = Vector2(180, 60 if mobile else 79)
	var trigger_y: float = 876 - card_size.y
	net_trigger = _button(self, "", Rect2(24, trigger_y, 215, card_size.y), func() -> void: net_picker.show())
	net_trigger.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	var icon_size: float = card_size.y - 10
	net_icon = _image(net_trigger, null, Rect2(7, 5, icon_size, icon_size))
	var title_x: float = icon_size + 14
	var text_y: float = (card_size.y - 54) * 0.5
	net_title = _label(net_trigger, "", Rect2(title_x, text_y, 111, 30), 20)
	net_price = _amount(net_trigger, _mark(7), Rect2(title_x, text_y + 30, 92, 24), "", "每发价格", 17)
	shape_icon = _image(net_trigger, null, Rect2(143, text_y + 30, 32, 24))
	shape_icon.stretch_mode = TextureRect.STRETCH_SCALE
	var arrow: Line2D = Line2D.new()
	var mid: float = card_size.y * 0.5
	arrow.points = PackedVector2Array([Vector2(186, mid + 3), Vector2(193, mid - 4), Vector2(200, mid + 3)])
	arrow.width = 3
	arrow.default_color = INK
	arrow.antialiased = true
	net_trigger.add_child(arrow)

	net_picker = _modal()
	net_picker.z_index = 5
	var backdrop: ColorRect = net_picker.get_child(0)
	backdrop.color.a = 0.16
	var dismiss: Button = _button(backdrop, "", Rect2(), net_picker.hide)
	dismiss.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dismiss.self_modulate.a = 0
	dismiss.accessibility_name = "收起渔网选择"
	var panel_size: Vector2 = Vector2(2 * card_size.x + 32, 3 * card_size.y + 96)
	var panel: Panel = _panel(net_picker, Rect2(Vector2(24, trigger_y - 8 - panel_size.y), panel_size))
	panel.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	for shape: String in NetDefinition.SHAPE_NAMES:
		var elongated: bool = shape == NetDefinition.LONG
		var x: float = 12 + (card_size.x + 8 if elongated else 0.0)
		var mode_button: Button = _button(panel, "", Rect2(x, 12, card_size.x, 48), func() -> void:
			net_picker.hide()
			net_selected.emit(selected_id, shape)
		)
		var icon_size_mode: Vector2 = Vector2(50, 20) if elongated else Vector2(33, 33)
		var shape_rect := Rect2(Vector2(49, 24) - icon_size_mode * 0.5, icon_size_mode)
		var icon: TextureRect = _image(mode_button, preload("res://assets/art/cast_net.png"), shape_rect)
		icon.stretch_mode = TextureRect.STRETCH_SCALE
		_label(mode_button, NetDefinition.SHAPE_NAMES[shape], Rect2(85, 0, 82, 48), 20)
		mode_button.accessibility_name = NetDefinition.SHAPE_NAMES[shape]
		shape_buttons[shape] = mode_button
	for index: int in range(catalog.nets.size()):
		var net: NetDefinition = catalog.nets[index]
		var cell: Vector2 = Vector2(index % 2, floori(index / 2.0))
		var rect: Rect2 = Rect2(Vector2(12, 68) + cell * (card_size + Vector2(8, 8)), card_size)
		var button: Button = _button(panel, "", rect, func() -> void:
			net_picker.hide()
			net_selected.emit(net.id, selected_shape)
		)
		var rank: String = NET_RANKS[net.tier - 1]
		button.accessibility_name = "%s %s，每发 %d 金币" % [rank, net.display_name, net.coin_cost]
		button.tooltip_text = button.accessibility_name
		var diameter: float = 47 if mobile else 58
		var badge: Panel = Panel.new()
		badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
		badge.clip_children = CanvasItem.CLIP_CHILDREN_AND_DRAW
		badge.size = Vector2.ONE * diameter
		badge.position = Vector2(10, (card_size.y - diameter) * 0.5)
		var badge_style: StyleBoxFlat = _style(Color("d6e9df") if index < 3 else Color("f1dfbc"), Color("faf7df"), 36)
		badge_style.shadow_size = 0
		badge.add_theme_stylebox_override("panel", badge_style)
		button.add_child(badge)
		var mesh: TextureRect = _image(badge, net.icon, Rect2(Vector2.ONE * 2, badge.size - Vector2.ONE * 4))
		mesh.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		var check: Label = _label(button, "✓", Rect2(badge.position + Vector2.ONE * (diameter - 19), Vector2(22, 22)), 15, Color.WHITE)
		var stamp: StyleBoxFlat = StyleBoxFlat.new()
		stamp.bg_color = Color("176b65")
		stamp.set_corner_radius_all(12)
		check.add_theme_stylebox_override("normal", stamp)
		check.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		check.hide()
		net_checks[net.id] = check
		var text_x: float = badge.position.x + diameter + 7
		var name_y: float = 3 if mobile else 9
		_label(button, "%s %s" % [rank, net.display_name], Rect2(text_x, name_y, card_size.x - text_x - 4, 30), 20)
		_amount(button, _mark(7), Rect2(text_x, name_y + 30, card_size.x - text_x - 4, 23), str(net.coin_cost), "每发 %d 金币" % net.coin_cost, 17)
		net_buttons[net.id] = button
	net_picker.hide()

func blocks_aim() -> bool:
	return basket_open or net_picker.visible

func _modal() -> Control:
	var layer: Control = Control.new()
	layer.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(layer)
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var backdrop: ColorRect = ColorRect.new()
	backdrop.color = Color(0.05, 0.24, 0.27, 0.30)
	backdrop.size = Vector2(1600, 900)
	layer.add_child(backdrop)
	return layer

func _panel(parent: Node, rect: Rect2) -> Panel:
	var panel: Panel = Panel.new()
	panel.position = rect.position
	panel.size = rect.size
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.add_theme_stylebox_override("panel", _style(Color("fff8e9"), Color("fffcef"), 21))
	parent.add_child(panel)
	return panel

func _build_basket() -> void:
	basket_layer = _modal()
	var panel: Panel = _panel(basket_layer, Rect2(845, 174, 710, 567))
	panel.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
	_label(panel, "鱼篓", Rect2(30, 21, 420, 48), 32, INK)
	basket_record = _label(panel, "", Rect2(32, 76, 640, 35), 19, MUTED)
	_button(panel, "关闭", Rect2(588, 25, 92, 48), func() -> void: basket_toggled.emit())
	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.position = Vector2(28, 126)
	scroll.size = Vector2(654, 342)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	panel.add_child(scroll)
	basket_rows = VBoxContainer.new()
	basket_rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	basket_rows.add_theme_constant_override("separation", 10)
	scroll.add_child(basket_rows)
	sell_all = _button(panel, "全部出售", Rect2(62, 491, 586, 51), func() -> void: sell_requested.emit(""))
	sell_all.theme_type_variation = &"SeaButton"
	basket_layer.hide()

func refresh_wallet(wallet: Dictionary) -> void:
	target_wallet = int(wallet.coins)
	wallet_label.accessibility_name = "金币 %s" % format_amount(target_wallet)
	if not wallet_initialized:
		shown_wallet = target_wallet
		wallet_initialized = true
	if shown_ammo != int(wallet.ammo):
		shown_ammo = int(wallet.ammo)
		ammo_label.text = "× %s" % format_amount(shown_ammo)
		ammo_label.accessibility_name = "剩余弹药 %d 发" % shown_ammo

func refresh_inventory(inventory: Array, count: int, best_net: int) -> void:
	basket_button.text = "× %s" % format_amount(count)
	basket_button.tooltip_text = "打开鱼篓"
	basket_button.accessibility_name = "鱼篓，%d 尾" % count
	basket_record.visible = best_net > 0
	basket_record.text = "单网纪录　%d 尾" % best_net
	if basket_open:
		_build_basket_rows(inventory)

func refresh_settings(settings: Dictionary) -> void:
	sound_button.tooltip_text = "静音" if settings.sound else "开启声音"
	sound_button.accessibility_name = sound_button.tooltip_text
	sound_button.icon = _mark(2 if settings.sound else 3)
	sound_check.set_pressed_no_signal(bool(settings.sound))
	music_check.set_pressed_no_signal(bool(settings.get("music", true)))
	flash_check.set_pressed_no_signal(bool(settings.reduce_flash))
	quality_check.set_pressed_no_signal(settings.quality == "low")
	volume_slider.set_value_no_signal(float(settings.volume))

func select_net(id: String, shape: String = NetDefinition.ROUND) -> void:
	selected_id = id
	selected_shape = shape
	var current: NetDefinition = catalog.net_by_id(id)
	net_icon.texture = current.icon
	net_title.text = "%s %s" % [NET_RANKS[current.tier - 1], current.display_name]
	net_price.text = str(current.coin_cost)
	shape_icon.texture = current.mesh_texture
	shape_icon.size = Vector2(37, 15) if shape == NetDefinition.LONG else Vector2(24, 24)
	shape_icon.position = Vector2(158, net_price.position.y + 12) - shape_icon.size * 0.5
	net_trigger.accessibility_name = "切换渔网，当前%s，%s，每发 %d 金币" % [net_title.text, NetDefinition.SHAPE_NAMES[shape], current.coin_cost]
	net_trigger.tooltip_text = net_trigger.accessibility_name
	for mode: String in shape_buttons:
		shape_buttons[mode].theme_type_variation = &"SelectedNet" if mode == shape else &"Button"
		shape_buttons[mode].accessibility_description = "已选中" if mode == shape else ""
	for net: NetDefinition in catalog.nets:
		var selected: bool = net.id == id
		net_buttons[net.id].theme_type_variation = &"SelectedNet" if selected else &"Button"
		net_buttons[net.id].accessibility_description = "已选中" if selected else ""
		net_checks[net.id].visible = selected

func _build_basket_rows(inventory: Array) -> void:
	for row: Node in basket_rows.get_children():
		basket_rows.remove_child(row)
		row.queue_free()
	var total: int = 0
	var grouped: Dictionary = {}
	for entry: Dictionary in inventory:
		var id: String = entry.fish_id
		if not grouped.has(id):
			grouped[id] = {"quantity": 0, "income": 0, "prices": []}
		grouped[id].quantity += int(entry.quantity)
		grouped[id].income += int(entry.unit_value) * int(entry.quantity)
		if int(entry.unit_value) not in grouped[id].prices:
			grouped[id].prices.append(int(entry.unit_value))
	for id: String in grouped:
		var info: Dictionary = grouped[id]
		var row: HBoxContainer = HBoxContainer.new()
		row.custom_minimum_size = Vector2(640, 88)
		row.add_theme_constant_override("separation", 14)
		basket_rows.add_child(row)
		var image: TextureRect = TextureRect.new()
		image.texture = catalog.fish[id].texture
		image.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		image.custom_minimum_size = Vector2(98, 78)
		image.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		image.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		row.add_child(image)
		var details: VBoxContainer = VBoxContainer.new()
		details.alignment = BoxContainer.ALIGNMENT_CENTER
		details.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(details)
		var label: Label = Label.new()
		var prices: String = str(info.prices[0]) if info.prices.size() == 1 else "%d–%d" % [info.prices.min(), info.prices.max()]
		label.text = "%s × %d" % [catalog.fish[id].display_name, info.quantity]
		if catalog.fish[id].spawn_kind == "shark":
			label.add_theme_color_override("font_color", Color("935119"))
		label.add_theme_font_size_override("font_size", 20)
		details.add_child(label)
		var price_row: Control = Control.new()
		price_row.custom_minimum_size = Vector2(0, 27)
		details.add_child(price_row)
		_amount(price_row, _mark(7), Rect2(0, 0, 235, 27), "%s / 尾" % prices, "每尾 %s 金币" % prices, 17)
		if grouped.size() > 1:
			var button: Button = Button.new()
			button.text = "出售  +%s" % format_amount(int(info.income))
			button.focus_mode = Control.FOCUS_NONE
			button.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			button.custom_minimum_size = Vector2(170, 59)
			button.pressed.connect(func() -> void: sell_requested.emit(id))
			row.add_child(button)
		total += int(info.income)
	if grouped.is_empty():
		var empty: Label = Label.new()
		empty.text = "暂无渔获"
		empty.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		empty.custom_minimum_size = Vector2(630, 240)
		empty.add_theme_color_override("font_color", MUTED)
		basket_rows.add_child(empty)
	sell_all.visible = not grouped.is_empty()
	var sell_action: String = "出售" if grouped.size() == 1 else "全部出售"
	sell_all.text = "%s  +%s" % [sell_action, format_amount(total)]
	sell_all.disabled = total <= 0

func _build_menu() -> void:
	menu_layer = _modal()
	menu_layer.z_index = 10
	menu_panel = _panel(menu_layer, Rect2(480, 184, 640, 532))
	menu_panel.set_anchors_preset(Control.PRESET_CENTER)
	menu_icon = _image(menu_panel, _mark(0), Rect2(34, 23, 52, 52))
	menu_title = _label(menu_panel, "已暂停", Rect2(100, 20, 498, 58), 32, INK)
	menu_message = _label(menu_panel, "", Rect2(36, 84, 568, 99), 22, MUTED)
	menu_message.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	supply_rewards = Control.new()
	supply_rewards.position = Vector2(40, 89)
	supply_rewards.size = Vector2(560, 80)
	supply_rewards.mouse_filter = Control.MOUSE_FILTER_IGNORE
	menu_panel.add_child(supply_rewards)
	_amount(supply_rewards, _mark(8), Rect2(48, 8, 210, 62), "× " + format_amount(EconomyService.SUPPLY_AMMO), "弹药 %d 发" % EconomyService.SUPPLY_AMMO, 29)
	_amount(supply_rewards, _mark(7), Rect2(309, 8, 218, 62), "× " + format_amount(EconomyService.SUPPLY_COINS), "金币 %d" % EconomyService.SUPPLY_COINS, 29)
	settings_box = VBoxContainer.new()
	settings_box.position = Vector2(36, 97)
	settings_box.size = Vector2(568, 240)
	settings_box.add_theme_constant_override("separation", 10)
	menu_panel.add_child(settings_box)
	sound_check = CheckButton.new()
	sound_check.text = "声音"
	sound_check.focus_mode = Control.FOCUS_NONE
	sound_check.toggled.connect(func(value: bool) -> void: setting_changed.emit("sound", value))
	settings_box.add_child(sound_check)
	music_check = CheckButton.new()
	music_check.text = "配乐"
	music_check.focus_mode = Control.FOCUS_NONE
	music_check.toggled.connect(func(value: bool) -> void: setting_changed.emit("music", value))
	settings_box.add_child(music_check)
	flash_check = CheckButton.new()
	flash_check.text = "减少闪光"
	flash_check.focus_mode = Control.FOCUS_NONE
	flash_check.toggled.connect(func(value: bool) -> void: setting_changed.emit("reduce_flash", value))
	settings_box.add_child(flash_check)
	quality_check = CheckButton.new()
	quality_check.text = "低画质"
	quality_check.focus_mode = Control.FOCUS_NONE
	quality_check.toggled.connect(func(value: bool) -> void: setting_changed.emit("quality", "low" if value else "high"))
	settings_box.add_child(quality_check)
	var volume_text: Label = Label.new()
	volume_text.text = "音量"
	settings_box.add_child(volume_text)
	volume_slider = HSlider.new()
	volume_slider.min_value = 0
	volume_slider.max_value = 1
	volume_slider.step = 0.05
	volume_slider.custom_minimum_size.y = 36
	volume_slider.focus_mode = Control.FOCUS_NONE
	volume_slider.value_changed.connect(func(value: float) -> void: setting_changed.emit("volume", value))
	for state: String in ["slider", "grabber_area", "grabber_area_highlight"]:
		var track: StyleBoxFlat = StyleBoxFlat.new()
		track.bg_color = Color("d3e2db") if state == "slider" else Color("297f78")
		track.content_margin_top = 3
		track.content_margin_bottom = 3
		track.set_corner_radius_all(4)
		volume_slider.add_theme_stylebox_override(state, track)
	settings_box.add_child(volume_slider)
	menu_buttons = HBoxContainer.new()
	menu_buttons.size = Vector2(568, 54)
	menu_buttons.alignment = BoxContainer.ALIGNMENT_CENTER
	menu_buttons.add_theme_constant_override("separation", 16)
	menu_panel.add_child(menu_buttons)
	menu_layer.hide()

func show_menu(kind: String, message: String = "") -> void:
	net_picker.hide()
	current_state = kind
	menu_layer.show()
	settings_box.visible = kind == "pause"
	supply_rewards.visible = kind == "supply"
	menu_message.visible = kind not in ["pause", "supply"]
	menu_panel.size.y = 532 if kind == "pause" else 277
	menu_panel.position.y = (menu_layer.size.y - menu_panel.size.y) * 0.5
	menu_buttons.position = Vector2(36, menu_panel.size.y - 89)
	menu_icon.texture = _mark(4 if kind == "supply" else 0)
	menu_message.text = message
	for child: Node in menu_buttons.get_children():
		menu_buttons.remove_child(child)
		child.queue_free()
	var actions: Array[Array] = []
	match kind:
		"pause":
			menu_title.text = "已暂停"
			actions = [["继续", "resume"], ["保存并退出", "quit"]]
		"supply":
			menu_title.text = "每日补给"
			actions = [["领取", "claim_supply"], ["返回", "resume"]]
		"saving_error":
			menu_title.text = "进度尚未保存"
			actions = [["重试保存", "retry_save"]]
		"load_error":
			menu_title.text = "需要恢复存档"
			actions = [["重新读取", "retry_load"], ["新建存档…", "confirm_new"]]
		"confirm_new":
			menu_title.text = "确认新建存档"
			menu_message.text = "现有存档将归档，新游戏从头开始。"
			actions = [["确认新建", "new_game"], ["返回", "retry_load"]]
	for action: Array in actions:
		var button: Button = Button.new()
		button.text = action[0]
		if action[1] == "claim_supply":
			claim_button = button
		button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		if action[1] in ["resume", "claim_supply", "retry_save", "retry_load"] and action == actions[0]:
			button.theme_type_variation = &"SeaButton"
		button.custom_minimum_size = Vector2(218, 54)
		button.focus_mode = Control.FOCUS_NONE
		button.pressed.connect(func() -> void: menu_requested.emit(action[1]))
		menu_buttons.add_child(button)

func refresh_supply(available: bool) -> void:
	claim_button.disabled = not available
	claim_button.text = "领取" if available else "今日已领取"

func close_menu() -> void:
	menu_layer.hide()
	current_state = ""

func toggle_basket(inventory: Array) -> void:
	basket_open = not basket_open
	if basket_open:
		toast_time = 0
		toast_label.hide()
		basket_button.remove_theme_color_override("font_color")
		_build_basket_rows(inventory)
	basket_layer.visible = basket_open

func show_first_catch() -> void:
	if basket_open:
		toast("点击出售渔获")
	else:
		basket_button.add_theme_color_override("font_color", Color("ffdc85"))
		toast("打开鱼篓出售渔获")

func toast(message: String) -> void:
	toast_label.text = message
	toast_label.show()
	toast_label.reset_size()
	toast_label.position.x = (size.x - toast_label.size.x) * 0.5
	toast_time = 2.5

func update_warning(state: String, remaining: float) -> void:
	warning_label.visible = state == "warning"
	if warning_label.visible:
		warning_label.text = "星翼宝鲂　%d 秒后出现" % ceili(remaining)

func animate(delta: float) -> void:
	var speed: float = absf(target_wallet - shown_wallet) / maxf(delta, wallet_seconds) if wallet_seconds > 0 else maxf(20, absf(target_wallet - shown_wallet) * 7)
	shown_wallet = move_toward(shown_wallet, target_wallet, speed * delta)
	wallet_seconds = maxf(0, wallet_seconds - delta)
	wallet_label.text = format_amount(roundi(shown_wallet))
	wallet_pulse = maxf(0, wallet_pulse - delta)
	wallet_bag.scale = Vector2.ONE * (1 + sin(wallet_pulse / 0.22 * PI) * 0.12)
	toast_time = maxf(0, toast_time - delta)
	toast_label.visible = toast_time > 0

static func format_amount(value: int) -> String:
	var digits: String = str(value)
	var result: String = ""
	for index: int in range(digits.length()):
		if index > 0 and (digits.length() - index) % 3 == 0:
			result += ","
		result += digits[index]
	return result
