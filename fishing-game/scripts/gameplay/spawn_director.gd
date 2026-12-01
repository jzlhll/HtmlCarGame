class_name SpawnDirector
extends RefCounted

const TIDAL_FORMATION: int = 4
const FIRST_TIDE: float = 5.0

var event: EventDefinition = preload("res://resources/events/starwing_bonus.tres")
var timers: Dictionary = {"school": 1.0, "tide": FIRST_TIDE, "medium": 3.0, "large": 28.0, "shark": 145.0,
	"bonus": 45.0, "warning": 0.0, "reward": 0.0, "bonus_state": "waiting"}

func initialize(rng: RandomNumberGenerator) -> void:
	timers.shark = rng.randf_range(120, 180)
	timers.bonus = rng.randf_range(event.first_interval.x, event.first_interval.y)

func simulate(delta: float, basket_open: bool, fishes: Array[FishActor], catalog: GameCatalog, rng: RandomNumberGenerator, spawn: Callable) -> void:
	var counts: Dictionary = {"medium": 0, "large": 0, "shark": 0, "bonus": 0}
	var schools: Dictionary = {}
	var total: int = 0
	for fish: FishActor in fishes:
		if fish.state in [FishActor.State.REMOVED, FishActor.State.CAPTURED]:
			continue
		total += 1
		if fish.definition.spawn_kind == "school":
			schools[fish.school_id] = true
		else:
			counts[fish.definition.spawn_kind] = int(counts.get(fish.definition.spawn_kind, 0)) + 1
	for key: String in ["school", "tide", "medium", "large", "shark"]:
		timers[key] = maxf(0, float(timers[key]) - delta)
	match str(timers.bonus_state):
		"waiting":
			timers.bonus = maxf(0, float(timers.bonus) - delta)
			if float(timers.bonus) <= 0 and not basket_open and total < 60 and int(counts.shark) == 0:
				timers.bonus_state = "warning"
				timers.warning = event.warning_seconds
		"warning":
			timers.warning = maxf(0, float(timers.warning) - delta)
			if float(timers.warning) <= 0:
				spawn.call(catalog.fish.starwing_bonus, 1, 0)
				timers.bonus_state = "active"
				total += 1
		"active":
			if int(counts.bonus) == 0:
				_finish_bonus(rng)
		"rewarding":
			timers.reward = maxf(0, float(timers.reward) - delta)
			if float(timers.reward) <= 0:
				_finish_bonus(rng)
	var reserved: int = 1 if timers.bonus_state == "warning" else 0
	if float(timers.shark) <= 0 and int(counts.shark) == 0 and timers.bonus_state == "waiting" and float(timers.bonus) > 25 and total < 60 - reserved:
		spawn.call(catalog.fish.great_shark, 1, 0)
		timers.shark = rng.randf_range(120, 180)
		counts.shark = 1
		total += 1
	if schools.size() < 3 and total < 45 - reserved:
		var quiet_water: bool = timers.bonus_state == "waiting" and int(counts.shark) == 0 and minf(timers.bonus, timers.shark) > 15.0
		if float(timers.tide) <= 0 and quiet_water:
			spawn.call(catalog.fish.silver_sardine, 10, TIDAL_FORMATION)
			timers.tide = rng.randf_range(48, 65)
			timers.school = rng.randf_range(7, 12)
			total += 10
		elif float(timers.school) <= 0:
			var fish: FishDefinition = catalog.schooling_fish[rng.randi_range(0, catalog.schooling_fish.size() - 1)]
			var count: int = mini(rng.randi_range(fish.group_range.x, fish.group_range.y), 59 - total - reserved)
			spawn.call(fish, count, rng.randi_range(0, 3))
			timers.school = rng.randf_range(7, 12)
			total += count
	if float(timers.medium) <= 0 and int(counts.medium) < 6 and total < 59 - reserved:
		var fish: FishDefinition = catalog.medium_fish[rng.randi_range(0, catalog.medium_fish.size() - 1)]
		var count: int = mini(rng.randi_range(fish.group_range.x, fish.group_range.y), mini(6 - int(counts.medium), 59 - total - reserved))
		spawn.call(fish, count, 1)
		timers.medium = rng.randf_range(5, 9)
		total += count
	if float(timers.large) <= 0 and int(counts.large) < 2 and total < 59 - reserved:
		var fish: FishDefinition = catalog.large_fish[rng.randi_range(0, catalog.large_fish.size() - 1)]
		spawn.call(fish, 1, 0)
		timers.large = rng.randf_range(25, 40)

func start_reward() -> void:
	timers.bonus_state = "rewarding"
	timers.reward = event.reward_seconds

func _finish_bonus(rng: RandomNumberGenerator) -> void:
	timers.bonus_state = "waiting"
	timers.bonus = rng.randf_range(event.interval.x, event.interval.y)
