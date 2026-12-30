import * as THREE from "three";

/**
 * Hakemlerin kolunu dünyada bir yöne uzatır (kart, bayrak, tabela). Animasyonun yazdığı açılar
 * saklanır; her karede önce `restore`, iskelet güncellenince `point` çağrılır.
 */
export function armAim(root: THREE.Object3D) {
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const parent = new THREE.Quaternion();
  const own = new THREE.Quaternion();
  const none = new THREE.Quaternion();
  const saved: [THREE.Object3D, THREE.Quaternion][] = [];
  const arm = (s: "l" | "r") =>
    ["upperarm_", "lowerarm_", "hand_"].map((n) => root.getObjectByName(n + s));
  const arms = { l: arm("l"), r: arm("r") };

  /** Kemiği, çocuğu `aim` yönünde kalacak kadar çevirir. */
  function swing(bone: THREE.Object3D, child: THREE.Object3D, aim: THREE.Vector3, weight: number) {
    saved.push([bone, bone.quaternion.clone()]);
    bone.updateWorldMatrix(true, true);
    bone.getWorldPosition(from);
    child.getWorldPosition(to);
    turn.setFromUnitVectors(to.sub(from).normalize(), aim);
    turn.copy(none.identity().slerp(turn, weight));
    bone.parent!.getWorldQuaternion(parent);
    bone.getWorldQuaternion(own);
    bone.quaternion.copy(parent.invert().multiply(turn).multiply(own));
  }

  return {
    restore() {
      for (const [bone, q] of saved.splice(0)) bone.quaternion.copy(q);
    },
    /** Kolu uzatır; `hand` verilirse elin dünyadaki yeri oraya yazılır. */
    point(side: "l" | "r", aim: THREE.Vector3, weight: number, forearm = aim) {
      const [upper, lower, hand] = arms[side];
      if (!upper || !lower || !hand || weight <= 0) return;
      swing(upper, lower, aim, weight);
      swing(lower, hand, forearm, weight);
    },
    /** Elin yeri ve ön kolun yönü (dünya). */
    grip(side: "l" | "r", position: THREE.Vector3, direction: THREE.Vector3) {
      const [, lower, hand] = arms[side];
      if (!lower || !hand) return false;
      hand.updateWorldMatrix(true, false);
      hand.getWorldPosition(position);
      lower.getWorldPosition(from);
      direction.copy(position).sub(from).normalize();
      return true;
    },
  };
}
