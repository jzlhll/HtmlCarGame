shader_type canvas_item;
uniform float age = 0.0;
uniform vec4 rope_tint : source_color = vec4(0.7, 0.9, 0.86, 1.0);
varying vec4 vertex_color;
void vertex() {
	vertex_color = COLOR;
}
void fragment() {
	vec2 p = UV - vec2(0.5);
	float r = length(p);
	float a = atan(p.y, p.x);
	// 绳网在水中有轻微不均匀张力，保持绳结纹理与网孔真实可见。
	float ripple = sin(a * 5.0 + age * 8.0) * sin(r * 10.0 - age * 6.0) * 0.008;
	// 外圈坠子先落定，网心随后下沉；收网时折痕沿着绳股回到中央。
	float pocket = 1.0 - smoothstep(0.04, 0.46, r);
	float tension = smoothstep(0.08, 0.46, age) * (1.0 - smoothstep(0.58, 1.05, age));
	float folds = cos(a * 8.0 + r * 5.0) * smoothstep(0.4, 0.85, age);
	vec2 uv = vec2(0.5) + p * (1.0 + ripple + pocket * folds * 0.065);
	uv.y -= pocket * tension * 0.034;
	vec4 rope = texture(TEXTURE, uv);
	rope.rgb *= mix(vec3(0.78, 0.92, 0.91), rope_tint.rgb, 0.24);
	rope.rgb *= 1.0 - pocket * tension * 0.18 + folds * pocket * 0.06;
	COLOR = rope * vertex_color;
}
