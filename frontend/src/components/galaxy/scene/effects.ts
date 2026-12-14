// 后期处理：EffectComposer + RenderPass + UnrealBloomPass（半分辨率）+ OutputPass。
// 画面先画进一个开了多重采样的渲染目标，辉光在它上面做，色调映射（ACES）与 sRGB 转换由 OutputPass 统一做。
// 本模块只管这一条后期链路；画布尺寸与像素比由 StarScene.resize 经由 setSize 同步过来。

import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RENDER } from '../settings'

/** 后期处理链路：StarScene 每帧用 render 代替 renderer.render */
export interface PostProcessing {
  /** 把场景渲染到屏幕（辉光与色调映射都在里面） */
  render(): void
  /** 辉光强度（用户调聚焦压暗用：聚焦时 bloom 减半，否则残余亮度被 bloom 再晕开一圈） */
  setBloomStrength(strength: number): void
  /** 画布尺寸变了（CSS 像素）：连同渲染器当前的像素比一起同步给后期链路 */
  setSize(width: number, height: number): void
  /** 释放渲染目标与各个通道占的显卡资源 */
  dispose(): void
}

/**
 * 建后期处理链路。width / height 是画布的 CSS 像素；渲染器的像素比此时应当已经设好——
 * EffectComposer 只在构造时读它一次，之后像素比变了要走 setSize 同步。
 */
export const createPostProcessing = (
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number
): PostProcessing => {
  // 画面不直接画到屏幕：渲染进渲染目标时材质不做色调映射，色调映射与 sRGB 转换都由 OutputPass 做
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  // EffectComposer 默认建的渲染目标没有多重采样：画面先画进它，WebGLRenderer 的 antialias 就不起作用了，
  // 所以自己建一个带多重采样的。尺寸按渲染器的像素比算
  const pixelRatio = renderer.getPixelRatio()
  const renderTarget = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: RENDER.msaaSamples
  })
  // 与 EffectComposer 自建的那两个缓冲同一个命名，调试工具里认得出来
  renderTarget.texture.name = 'EffectComposer.rt1'
  const composer = new EffectComposer(renderer, renderTarget)
  composer.addPass(new RenderPass(scene, camera))
  // UnrealBloomPass 的 setSize 自己把内部的渲染目标对半分，辉光就是半分辨率的
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    RENDER.bloomStrength,
    RENDER.bloomRadius,
    RENDER.bloomThreshold
  )
  composer.addPass(bloomPass)
  const outputPass = new OutputPass()
  composer.addPass(outputPass)

  // EffectComposer 里记着的像素比
  let composerPixelRatio = pixelRatio

  const setSize = (cssWidth: number, cssHeight: number): void => {
    const current = renderer.getPixelRatio()
    // 像素比变了先同步给 composer：它的 setSize 按记着的像素比分配渲染目标
    if (current !== composerPixelRatio) {
      composer.setPixelRatio(current)
      composerPixelRatio = current
    }
    composer.setSize(cssWidth, cssHeight)
  }
  // 自己传渲染目标时，composer 把渲染目标的像素尺寸当成了画布的 CSS 尺寸：按真正的 CSS 尺寸设一次才对得上
  setSize(width, height)

  return {
    render: () => composer.render(),
    setBloomStrength: (strength: number) => {
      bloomPass.strength = strength
    },
    setSize,
    dispose: () => {
      bloomPass.dispose()
      outputPass.dispose()
      // 两个渲染目标与内部的拷贝通道
      composer.dispose()
    }
  }
}
