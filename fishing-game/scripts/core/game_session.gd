class_name GameSession
extends Node2D

enum State { PLAYING, PAUSED, SAVING_ERROR, LOAD_ERROR }
var state: State = State.PLAYING
@onready var music: AudioStreamPlayer = $LagoonMusic
var catalog: GameCatalog
var economy: EconomyService = EconomyService.new()
var saves: SaveRepository = SaveRepository.new()
var inputs: InputRouter = InputRouter.new()
var resolver: CaptureResolver = CaptureResolver.new()
var director: SpawnDirector = SpawnDirector.new()
var rng: RandomNumberGenerator = RandomNumberGenerator.new()
var cannon: CannonController
var shots: ShotSystem
var effects: EffectsDirector
var seabed: SeabedView
var hud: HudController
var fish_layer: Node2D
var fishes: Array[FishActor] = []
var next_id: int = 1
var clock: float = 0
var save_elapsed: float = 0
var supply_refresh_left: float = 0
var dirty: bool = false
var inventory_changed: bool = false
var pending_feedback: Array[Callable] = []
var notice_cooldown: float = 0
var last_bonus_state: String = "waiting"
var portrait: bool = false
var quitting: bool = false
var mobile_safe_rect: Rect2 = Rect2(0, 0, 1600, 900)

func _ready() -> void:
	get_tree().auto_accept_quit = false
	catalog = GameCatalog.new()
	rng.randomize()
	seabed = SeabedView.new()
	add_child(seabed)
	fish_layer = Node2D.new()
	add_child(fish_layer)
	shots = ShotSystem.new()
	add_child(shots)
	cannon = CannonController.new()
	add_child(cannon)
	effects = EffectsDirector.new()
	add_child(effects)
	var ui: CanvasLayer = CanvasLayer.new()
	add_child(ui)
	hud = HudController.new()
	hud.catalog = catalog
	hud.mobile = inputs.mobile
	ui.add_child(hud)
	hud.net_selected.connect(_select_net)
	hud.net_picker.visibility_changed.connect(inputs.clear)
	hud.basket_toggled.connect(_toggle_basket)
	hud.sell_requested.connect(_sell)
	hud.menu_requested.connect(_menu)
	hud.setting_changed.connect(_setting)
	effects.coin_arrived.connect(func() -> void: hud.wallet_pulse = 0.22)
	_load_game()
	get_viewport().size_changed.connect(_check_orientation)
	_check_orientation()

func _load_game() -> void:
	var loaded: Dictionary = saves.read_save()
	if not saves.last_error.is_empty():
		state = State.LOAD_ERROR
		hud.show_menu("load_error", saves.last_error)
		return
	if loaded.is_empty():
		_new_game()
		return
	economy.data = loaded
	economy.data.selected_net_shape = loaded.get("selected_net_shape", NetDefinition.ROUND)
	state = State.PLAYING
	_restore(loaded.session_snapshot)
	economy.data.selected_net_id = catalog.net_by_id(str(economy.data.selected_net_id)).id
	_apply_settings()
	hud.refresh_wallet(economy.data.wallet)
	hud.refresh_inventory(economy.data.inventory, economy.inventory_count(), economy.best_net)
	hud.select_net(str(economy.data.selected_net_id), str(economy.data.selected_net_shape))
	hud.close_menu()
	inputs.clear()
	if not saves.recovery_message.is_empty():
		hud.toast(saves.recovery_message)

func _new_game() -> void:
	_clear_world()
	economy.new_game()
	rng.randomize()
	next_id = 1
	clock = 0
	director = SpawnDirector.new()
	director.initialize(rng)
	cannon.angle = 0
	cannon.cooldown = 0
	_spawn(catalog.fish.golden_grouper, 1, 0, Vector2(680, 325))
	var sardine: FishDefinition = catalog.fish.silver_sardine
	_spawn(sardine, sardine.group_range.x, 0, Vector2(500, 505))
	director.timers.school = rng.randf_range(7, 12)
	state = State.PLAYING
	hud.close_menu()
	_apply_settings()
	pending_feedback.append(hud.select_net.bind(str(economy.data.selected_net_id)))
	inventory_changed = true
	dirty = true
	_flush()

func _clear_world() -> void:
	for fish: FishActor in fishes:
		fish.queue_free()
	fishes.clear()
	shots.shots.clear()
	pending_feedback.clear()

func _restore(snap: Dictionary) -> void:
	_clear_world()
	next_id = int(snap.next_id)
	clock = float(snap.clock)
	rng.state = int(str(snap.rng_state))
	cannon.angle = float(snap.cannon_angle)
	cannon.cooldown = float(snap.cooldown)
	director.timers = snap.director.duplicate(true)
	if not director.timers.has("tide"):
		director.timers.tide = SpawnDirector.FIRST_TIDE
	for data: Dictionary in snap.fish:
		var fish: FishActor = FishActor.new()
		fish.setup(catalog.fish[data.definition], data)
		fish_layer.add_child(fish)
		fishes.append(fish)
	for data: Dictionary in snap.shots:
		shots.shots.append(data.duplicate(true))
	last_bonus_state = str(director.timers.bonus_state)

func _physics_process(delta: float) -> void:
	if state != State.PLAYING or portrait:
		return
	clock += delta
	save_elapsed += delta
	notice_cooldown = maxf(0, notice_cooldown - delta)
	var reduced: bool = bool(economy.data.settings.reduce_flash)
	cannon.simulate(delta, 0.0 if hud.blocks_aim() else inputs.turn_axis())
	if not hud.blocks_aim() and inputs.consume_fire():
		_fire()
	var shark_position: Vector2 = Vector2.INF
	for fish: FishActor in fishes:
		if fish.definition.spawn_kind == "shark" and fish.state in [FishActor.State.ENTERING, FishActor.State.SWIMMING, FishActor.State.ESCAPING]:
			shark_position = fish.position
			break
	var current: float = 0.0
	for fish: FishActor in fishes:
		fish.simulate(delta, reduced, shark_position, shots.water)
		if fish.tidal:
			current = maxf(current, smoothstep(0.0, 1.3, fish.age) * (1.0 - smoothstep(9.5, 13.0, fish.age)))
	seabed.simulate(delta, clock, reduced, current)
	fishes = fishes.filter(_keep_fish)
	shots.simulate(delta, fishes, _resolve_net)
	director.simulate(delta, hud.basket_open, fishes, catalog, rng, _spawn)
	if last_bonus_state != director.timers.bonus_state:
		dirty = true
		if director.timers.bonus_state == "warning":
			pending_feedback.append(func() -> void: effects.sound("warning"))
		last_bonus_state = str(director.timers.bonus_state)
	if dirty or save_elapsed >= 2:
		if not _flush():
			return
	effects.simulate(delta)

func _process(delta: float) -> void:
	if hud == null:
		return
	hud.animate(delta)
	hud.update_warning(str(director.timers.bonus_state), float(director.timers.warning))
	if hud.current_state == "supply":
		supply_refresh_left -= delta
		if supply_refresh_left <= 0:
			hud.refresh_supply(economy.can_claim_supply(EconomyService.local_day()))
			supply_refresh_left = 1.0

func _keep_fish(fish: FishActor) -> bool:
	if fish.state == FishActor.State.REMOVED:
		fish.queue_free()
		return false
	return fish.state not in [FishActor.State.CAPTURED, FishActor.State.REWARDING]

func _spawn(definition: FishDefinition, count: int, formation: int, lead_position: Vector2 = Vector2.INF) -> void:
	var group: int = _id()
	var direction: int = 1 if rng.randf() < 0.5 else -1
	var base_y: float = rng.randf_range(shots.water.position.y + 143, 520)
	var phase: float = rng.randf_range(0, TAU)
	var speed: float = rng.randf_range(definition.speed_range.x, definition.speed_range.y)
	var amplitude: float = rng.randf_range(18, 48)
	var tidal: bool = formation == SpawnDirector.TIDAL_FORMATION
	if tidal:
		direction = 1
		base_y = 520
		speed = 100
	if definition.spawn_kind == "bonus":
		base_y = 405
		amplitude = 65
	var half_length: float = definition.world_length * 0.5
	for index: int in range(count):
		var offset: Vector2 = Vector2.ZERO
		match formation:
			0: offset = Vector2(-index * 38, sin(index * 0.7) * 24)
			1: offset = Vector2(-index * 46, sin(index * 0.45) * 62)
			2: offset = Vector2(-index * 33, (index % 2) * 43 - 22)
			3: offset = Vector2(-index * 32 + rng.randf_range(-12, 12), rng.randf_range(-65, 65))
		var start: Vector2 = Vector2(shots.water.position.x - 70 - half_length if direction == 1 else shots.water.end.x + 70 + half_length, base_y)
		if lead_position != Vector2.INF:
			start = Vector2(lead_position.x if direction == 1 else 1600 - lead_position.x, lead_position.y)
		start += Vector2(offset.x * direction, offset.y)
		var data: Dictionary = {"id": _id(), "school": group, "position": [start.x, start.y], "origin": [start.x, start.y],
			"direction": direction, "speed": speed * (1 + index * 0.002), "age": 0.0,
			"phase": phase + index * 0.08, "amplitude": amplitude, "life": 65.0}
		if tidal:
			# 鱼群先在屏外游动，让水草提前提示来流方向。
			start.x -= 200
			data.origin = [start.x, start.y]
			var entry: Vector2 = start + FishActor.tide_offset(index, 0.0)
			data.position = [entry.x, entry.y]
			data.speed = speed
			data.tidal = true
		var fish: FishActor = FishActor.new()
		fish.setup(definition, data)
		if lead_position != Vector2.INF:
			fish.state = FishActor.State.SWIMMING
		fish_layer.add_child(fish)
		fishes.append(fish)
	if definition.spawn_kind == "shark":
		pending_feedback.append(func() -> void:
			effects.sound("fire", 0.45)
			hud.toast("深海巨鲨出现")
		)
	dirty = true

func _id() -> int:
	var result: int = next_id
	next_id += 1
	return result

func _fire() -> void:
	if state != State.PLAYING or hud.blocks_aim() or portrait or cannon.cooldown > 0 or shots.shots.size() >= 24:
		return
	var net: NetDefinition = catalog.net_by_id(str(economy.data.selected_net_id))
	if not economy.spend(net):
		if notice_cooldown <= 0:
			var message: String = "弹药不足" if int(economy.data.wallet.ammo) < net.ammo_cost else "金币不足"
			if economy.can_claim_supply(EconomyService.local_day()):
				message += "，点击补给"
			hud.toast(message)
			notice_cooldown = 2.5
		return
	shots.launch(_id(), cannon.muzzle(), cannon.direction_vector(), net.freeze(economy.data.selected_net_shape))
	cannon.fired()
	effects.sound("fire")
	dirty = true

func _resolve_net(center: Vector2, net: Dictionary) -> void:
	var caught: Array[FishActor] = []
	var basket_count: int = 0
	var event_reward: int = director.event.reward
	var stretch: Vector2 = NetDefinition.LONG_SCALE if net.get("shape", NetDefinition.ROUND) == NetDefinition.LONG else Vector2.ONE
	var angle: float = float(net.get("angle", 0.0))
	for fish: FishActor in fishes:
		if not resolver.covered(fish, center, float(net.radius), stretch, angle):
			continue
		if resolver.succeeds(fish, net, rng):
			if fish.definition.reward_mode == "bonus_direct":
				fish.state = FishActor.State.REWARDING
				economy.bonus(event_reward)
				director.start_reward()
			else:
				fish.state = FishActor.State.CAPTURED
				economy.capture(fish.definition, fish.instance_id)
				basket_count += 1
				inventory_changed = true
				if int(economy.data.statistics.captured) == 1:
					pending_feedback.append(hud.show_first_catch)
			caught.append(fish)
		else:
			fish.hit()
	economy.record_multi_catch(basket_count)
	pending_feedback.append(func() -> void:
		effects.open_net(center, net)
		var counts: Dictionary[String, int] = {}
		for fish: FishActor in caught:
			var fish_name: String = fish.definition.display_name
			counts[fish_name] = counts.get(fish_name, 0) + 1
			effects.capture_fish(fish, net, event_reward)
			if fish.definition.reward_mode == "bonus_direct":
				hud.wallet_seconds = director.event.reward_seconds
		if not caught.is_empty():
			effects.sound("capture")
			var at: Vector2 = (center - Vector2(0, 35)).clamp(shots.water.position + Vector2(130, 65),
				shots.water.end - Vector2(130, 30 * (counts.size() - 1)))
			for fish_name: String in counts:
				effects.floating("%s × %d" % [fish_name, counts[fish_name]], at, Color("ffdc85"), 2.0)
				at.y += 30
	)
	dirty = true

func _snapshot() -> Dictionary:
	var fish_data: Array[Dictionary] = []
	for fish: FishActor in fishes:
		if fish.state not in [FishActor.State.CAPTURED, FishActor.State.REWARDING, FishActor.State.REMOVED]:
			fish_data.append(fish.snapshot())
	return {"next_id": next_id, "clock": clock, "rng_state": str(rng.state),
		"cannon_angle": cannon.angle, "cooldown": cannon.cooldown,
		"fish": fish_data, "shots": shots.shots.duplicate(true), "director": director.timers.duplicate(true)}

func _flush() -> bool:
	if economy.data.is_empty():
		return false
	economy.data.session_snapshot = _snapshot()
	if not saves.write_save(economy.data):
		state = State.SAVING_ERROR
		_pause_audio(true)
		inputs.clear()
		hud.show_menu("saving_error", saves.last_error)
		return false
	if dirty:
		hud.refresh_wallet(economy.data.wallet)
	if inventory_changed:
		hud.refresh_inventory(economy.data.inventory, economy.inventory_count(), economy.best_net)
		inventory_changed = false
	dirty = false
	save_elapsed = 0
	for feedback: Callable in pending_feedback:
		feedback.call()
	pending_feedback.clear()
	return true

func _input(event: InputEvent) -> void:
	inputs.track(event)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		if event.keycode == KEY_ESCAPE and event.pressed and not event.echo:
			_handle_back()
			get_viewport().set_input_as_handled()
			return
		if state == State.PLAYING and not hud.blocks_aim():
			inputs.accept_key(event)
	if event is InputEventScreenTouch and event.pressed and inputs.mobile and event.index == inputs.primary_touch:
		var target: Vector2 = get_canvas_transform().affine_inverse() * event.position
		if state == State.PLAYING and not hud.blocks_aim() and not portrait and cannon.cooldown <= 0 and shots.water.has_point(target) and mobile_safe_rect.has_point(event.position) and target.y < 730:
			cannon.aim(target)
			_fire()
		get_viewport().set_input_as_handled()

func _select_net(id: String, shape: String) -> void:
	if state != State.PLAYING or (economy.data.selected_net_id == id and economy.data.selected_net_shape == shape):
		return
	economy.data.selected_net_id = id
	economy.data.selected_net_shape = shape
	dirty = true
	pending_feedback.append(func() -> void:
		hud.select_net(id, shape)
		effects.sound("ui")
	)
	_flush()

func _toggle_basket() -> void:
	if state != State.PLAYING:
		return
	inputs.clear()
	hud.toggle_basket(economy.data.inventory)
	effects.sound("ui")

func _sell(id: String) -> void:
	if state != State.PLAYING or not hud.basket_open:
		return
	var income: int = economy.sell(id)
	if income > 0:
		dirty = true
		inventory_changed = true
		pending_feedback.append(effects.sold.bind(income))
		_flush()

func _setting(key: String, value: Variant) -> void:
	if state != State.PAUSED:
		return
	economy.data.settings[key] = value
	_apply_settings()
	dirty = true
	_flush()

func _apply_settings() -> void:
	hud.refresh_settings(economy.data.settings)
	AudioServer.set_bus_mute(0, not bool(economy.data.settings.sound))
	AudioServer.set_bus_mute(AudioServer.get_bus_index(&"Music"), not bool(economy.data.settings.get("music", true)))
	if state == State.PLAYING and not music.playing and not music.stream_paused:
		music.play()
	effects.sound_enabled = bool(economy.data.settings.sound)
	effects.reduce_flash = bool(economy.data.settings.reduce_flash)
	effects.low_quality = economy.data.settings.quality == "low"
	seabed.low_quality = effects.low_quality
	seabed.simulate(0.0, clock, effects.reduce_flash, 0.0)
	cannon.reduce_flash = effects.reduce_flash
	AudioServer.set_bus_volume_db(0, linear_to_db(maxf(0.0001, float(economy.data.settings.volume))))

func _menu(action: String) -> void:
	inputs.clear()
	match action:
		"pause", "supply":
			if state != State.PLAYING:
				return
			state = State.PAUSED
			_pause_audio(true)
			if _flush():
				hud.show_menu(action)
				if action == "supply":
					hud.refresh_supply(economy.can_claim_supply(EconomyService.local_day()))
					supply_refresh_left = 1.0
		"resume":
			if state != State.PAUSED:
				return
			hud.close_menu()
			state = State.PLAYING
			_pause_audio(false)
		"sound":
			if state != State.PLAYING:
				return
			economy.data.settings.sound = not bool(economy.data.settings.sound)
			_apply_settings()
			dirty = true
			_flush()
		"claim_supply":
			if state != State.PAUSED or hud.current_state != "supply":
				return
			if not economy.supply():
				hud.refresh_supply(false)
				return
			dirty = true
			pending_feedback.append(func() -> void:
				hud.toast("已领取补给")
				effects.sound("supply")
			)
			if _flush():
				_menu("resume")
		"retry_save":
			if state == State.SAVING_ERROR and _flush():
				state = State.PAUSED
				hud.show_menu("pause")
		"retry_load":
			if state == State.LOAD_ERROR:
				_load_game()
		"confirm_new":
			if state == State.LOAD_ERROR:
				hud.show_menu("confirm_new")
		"new_game":
			if state == State.LOAD_ERROR and hud.current_state == "confirm_new":
				if saves.preserve_before_reset():
					_new_game()
				else:
					hud.show_menu("load_error", saves.last_error)
		"quit":
			if state == State.PAUSED and _flush():
				_quit_game()

func _quit_game() -> void:
	if quitting:
		return
	quitting = true
	music.stop()
	get_tree().paused = true
	# 流式音轨在混音线程释放，留出最后一轮音频缓冲再关闭场景。
	await get_tree().create_timer(0.12 + AudioServer.get_time_to_next_mix()).timeout
	get_tree().quit()

func _pause_audio(paused: bool) -> void:
	music.stream_paused = paused
	for player: AudioStreamPlayer in effects.players:
		player.stream_paused = paused

func _notification(what: int) -> void:
	if hud == null or quitting:
		return
	if what in [NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_APPLICATION_PAUSED]:
		# 切后台可能收不到手指抬起事件，恢复后从下一次按下重新跟踪。
		inputs.active_touches.clear()
		inputs.primary_touch = -1
		if state == State.PLAYING:
			_menu("pause")
	elif what == NOTIFICATION_WM_CLOSE_REQUEST:
		if state == State.LOAD_ERROR:
			get_tree().quit()
		elif state != State.SAVING_ERROR and _flush():
			_quit_game()
	elif what == NOTIFICATION_WM_GO_BACK_REQUEST:
		_handle_back()

func _handle_back() -> void:
	if state == State.PLAYING:
		if hud.net_picker.visible:
			hud.net_picker.hide()
		elif hud.basket_open:
			_toggle_basket()
		else:
			_menu("pause")
	elif state == State.PAUSED:
		_menu("resume")

func _check_orientation() -> void:
	if inputs.mobile:
		var viewport: Viewport = get_viewport()
		var visible: Rect2 = viewport.get_visible_rect()
		portrait = visible.size.y > visible.size.x
		hud.orientation_layer.visible = portrait
		if portrait and state == State.PLAYING:
			_menu("pause")
		# 世界原点仍以旧存档为准，横向两侧扩展，额外高度留给炮台上方的海域。
		var extra: Vector2 = visible.size - Vector2(1600, 900)
		var origin: Vector2 = Vector2(-extra.x * 0.5, -extra.y)
		viewport.canvas_transform = Transform2D(0.0, -origin)
		var sea: Rect2 = Rect2(origin, visible.size)
		seabed.fit_water(sea)
		shots.water = sea.grow_individual(-40, -102, -40, -134)
		mobile_safe_rect = visible
		var safe: Rect2 = Rect2(DisplayServer.get_display_safe_area())
		if safe.has_area():
			var inside: Rect2 = visible.intersection(viewport.get_screen_transform().affine_inverse() * safe)
			if inside.has_area():
				mobile_safe_rect = inside
		hud.fit_screen(visible, mobile_safe_rect)
	var to_world: Transform2D = get_canvas_transform().affine_inverse()
	effects.wallet_target = to_world * hud.wallet_bag.get_global_rect().get_center()
	effects.basket_target = to_world * hud.basket_button.get_global_rect().get_center()
