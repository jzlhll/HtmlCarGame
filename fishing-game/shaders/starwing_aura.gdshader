shader_type canvas_item;
render_mode unshaded;

uniform float event_time = 0.0;
uniform bool calm = false;
varying vec2 field;
varying float opacity;

void vertex() {
	field = VERTEX;
	opacity = COLOR.a;
}

void fragment() {
	vec2 p = field;
	float t = event_time;
	float breath = calm ? 1.0 : 1.0 + 0.045 * sin(t * 2.2);
	float distance_from_body = length((p - vec2(-0.07, 0.0)) * vec2(1.35, 1.18)) / breath;
	float veil = 1.0 - smoothstep(0.25, 0.89, distance_from_body);
	float core = 1.0 - smoothstep(0.16, 0.68, distance_from_body);
	float tail = clamp((-p.x - 0.20) / 1.28, 0.0, 1.0);
	float wake = 0.0;
	float wake_glow = 0.0;
	for (int i = 0; i < 2; i++) {
		float side = float(i) * 2.0 - 1.0;
		float curve = side * (0.32 - tail * 0.21) + 0.13 * sin(7.4 * tail - t * 1.7 + side) * tail;
		float d = abs(p.y - curve);
		float taper = smoothstep(0.0, 0.12, tail) * (1.0 - smoothstep(0.60, 1.0, tail));
		wake += (1.0 - smoothstep(0.005, 0.029 + tail * 0.012, d)) * taper;
		wake_glow += (1.0 - smoothstep(0.02, 0.075, d)) * taper;
	}
	float stars = 0.0;
	for (int i = 0; i < 9; i++) {
		float n = float(i);
		float travel = fract(t * 0.32 + n * 0.618);
		float y = sin(n * 17.21 + travel * 1.6) * (0.58 + 0.10 * travel);
		vec2 delta = abs(p - vec2(0.30 - 1.74 * travel, y));
		float size = 0.056 + 0.049 * fract(n * 0.381);
		float flare = min(delta.x * 3.1 + delta.y, delta.x + delta.y * 3.1);
		stars += (1.0 - smoothstep(0.48 * size, size, flare))
			* smoothstep(0.0, 0.12, travel) * (1.0 - smoothstep(0.70, 1.0, travel));
	}
	float light = clamp(wake + stars * (calm ? 0.72 : 1.0), 0.0, 1.0);
	vec3 haze = mix(vec3(0.38, 0.16, 0.84), vec3(0.93, 0.61, 1.0), core);
	vec3 color = mix(haze, vec3(1.0, 0.96, 0.70), light);
	COLOR = vec4(color, max(max(veil * 0.76, wake_glow * 0.58), light) * opacity);
}
