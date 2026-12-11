// 星球的大气边缘光：套在星球外面、放大到 RENDER.atmosphereScale 的一层背面网格，按「法线朝向镜头的程度」着色。
// 画的是背面（远离镜头的那一侧球面）：被星球本体挡住的部分过不了深度测试，露出来的只有轮廓外的那一圈。
// 在这一圈里越贴近轮廓，法线越正对镜头（|n·v| 越大），所以亮圈贴着轮廓、向外渐隐到 0。
// 几何体共享星球的球体，材质每颗一份——颜色跟着状态色过渡（见 StarScene.createPlanet 与 update）。
// 着色器编译错误只会在浏览器控制台里出现，这里没法离线校验。

import * as THREE from 'three'
import { RENDER } from '../settings'
import type { Disposable } from './assets'

// three 会给 ShaderMaterial 的着色器前置一段声明（precision、modelViewMatrix / projectionMatrix /
// normalMatrix、position / normal 等），下面不重复声明它们

const vertexShader = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    // 镜头空间里的法线，和「表面上指向镜头」的方向
    vNormal = normalize(normalMatrix * normal);
    vViewDirection = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float facingPower;

  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    // 法线朝向镜头的程度：轮廓外的那一圈里，越贴近轮廓越大
    float facing = clamp(abs(dot(normalize(vNormal), normalize(vViewDirection))), 0.0, 1.0);
    float rim = pow(facing, facingPower);
    gl_FragColor = vec4(color, opacity * rim);
  }
`

/** 大气边缘光的材质：只画背面、叠加混合、不写深度；登记进 disposables，由调用方释放 */
export const createAtmosphereMaterial = (color: number, disposables: Disposable[]): THREE.ShaderMaterial => {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(color) },
      opacity: { value: RENDER.atmosphereOpacity },
      facingPower: { value: RENDER.atmospherePower }
    },
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  disposables.push(material)
  return material
}
