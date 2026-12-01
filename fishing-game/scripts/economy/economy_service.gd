class_name EconomyService
extends RefCounted

const SUPPLY_AMMO: int = 1000
const SUPPLY_COINS: int = 5000

var data: Dictionary = {}
var best_net: int:
	get:
		return int(data.statistics.get("best_net", 0))

func new_game() -> void:
	data = {"schema_version": 1, "initialized": true,
		"wallet": {"coins": 50000, "ammo": 10000}, "inventory": [], "last_supply_day": 0,
		"selected_net_id": "net_qingxi", "selected_net_shape": NetDefinition.ROUND,
		"settings": {"sound": true, "music": true, "volume": 0.7, "reduce_flash": false, "quality": "high"},
		"statistics": {"captured": 0, "sold": 0, "bonus": 0, "best_net": 0}, "session_snapshot": {}}

func spend(net: NetDefinition) -> bool:
	if int(data.wallet.coins) < net.coin_cost or int(data.wallet.ammo) < net.ammo_cost:
		return false
	data.wallet.coins = int(data.wallet.coins) - net.coin_cost
	data.wallet.ammo = int(data.wallet.ammo) - net.ammo_cost
	return true

func capture(definition: FishDefinition, instance_id: int) -> void:
	for entry: Dictionary in data.inventory:
		if entry.fish_id == definition.id and int(entry.unit_value) == definition.sale_value:
			entry.quantity = int(entry.quantity) + 1
			data.statistics.captured = int(data.statistics.captured) + 1
			return
	data.inventory.append({"batch_id": instance_id, "fish_id": definition.id,
		"quantity": 1, "unit_value": definition.sale_value})
	data.statistics.captured = int(data.statistics.captured) + 1

func sell(fish_id: String = "") -> int:
	var income: int = 0
	var remaining: Array = []
	for entry: Dictionary in data.inventory:
		if fish_id.is_empty() or entry.fish_id == fish_id:
			income += int(entry.quantity) * int(entry.unit_value)
			data.statistics.sold = int(data.statistics.sold) + int(entry.quantity)
		else:
			remaining.append(entry)
	data.inventory = remaining
	data.wallet.coins = int(data.wallet.coins) + income
	return income

func record_multi_catch(count: int) -> bool:
	if count < 2 or count <= best_net:
		return false
	data.statistics.best_net = count
	return true

static func local_day() -> int:
	var date: Dictionary = Time.get_date_dict_from_system(false)
	return int(date.year) * 10000 + int(date.month) * 100 + int(date.day)

func can_claim_supply(day: int) -> bool:
	return day > int(data.get("last_supply_day", 0))

func supply() -> bool:
	var today: int = local_day()
	if not can_claim_supply(today):
		return false
	data.last_supply_day = today
	data.wallet.coins = int(data.wallet.coins) + SUPPLY_COINS
	data.wallet.ammo = int(data.wallet.ammo) + SUPPLY_AMMO
	return true

func bonus(amount: int) -> void:
	data.wallet.coins = int(data.wallet.coins) + amount
	data.statistics.bonus = int(data.statistics.bonus) + 1

func inventory_count() -> int:
	var count: int = 0
	for entry: Dictionary in data.inventory:
		count += int(entry.quantity)
	return count
